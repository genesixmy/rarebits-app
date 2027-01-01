import { startTestSession } from "../_shared/vault-test-session.ts";

export type Settings = {
  base: string;
  service: string;
  gate: string;
  store: string;
  testKey: string;
  webhookConfigured: boolean;
};

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const staging = "https://wjmuqyzwccaaydpkipnb.supabase.co";

// Supabase verifies JWTs at the gateway (verify_jwt=true). The service
// token supplied by the CLI and the injected key can differ. Forward the
// caller's own bearer to PostgREST so the service-only RPC enforces the role.
function serverBearer(value: string | null) {
  if (!value?.startsWith("Bearer ")) return false;
  try {
    const parts = value.slice(7).split(".");
    if (parts.length !== 3 || !parts[2]) return false;
    const claims = JSON.parse(
      atob(parts[1].replaceAll("-", "+").replaceAll("_", "/")),
    );
    return claims.role === "service_role" &&
      claims.ref === "wjmuqyzwccaaydpkipnb";
  } catch {
    return false;
  }
}

// Only the trusted Vault server may request a session. It owns the tab
// capability and revalidates the buyer. The database repeats the owner check.
export async function handle(
  req: Request,
  config: Settings,
  send: typeof fetch = fetch,
  start = startTestSession,
) {
  const headers = {
    "cache-control": "private, no-store",
    "content-type": "application/json",
  };
  const reply = (status: number, data?: unknown) =>
    new Response(data ? JSON.stringify(data) : null, { status, headers });
  const bearer = req.headers.get("authorization") ?? "";
  const { base, service, gate, store, testKey } = config;
  if (req.method !== "POST") return reply(405);
  if (
    base !== staging || !service || !uuid.test(store) ||
    !/^[a-f0-9]{64}$/.test(gate)
  ) return reply(503);
  if (
    req.headers.has("origin") ||
    !serverBearer(bearer) ||
    req.headers.get("x-vault-gateway") !== gate
  ) return reply(403);
  if (
    new URL(req.url).search ||
    req.headers.get("content-type") !== "application/json"
  ) return reply(400);
  const body = await req.json().catch(() => null);
  if (!body || body.store !== store) return reply(400);
  const enabled = config.webhookConfigured &&
    /^sk_test_[A-Za-z0-9]{16,}$/.test(testKey);
  if (body.action === "ready" && Object.keys(body).length === 2) {
    // A working test key alone never makes a shop eligible.
    if (!enabled) return reply(200, { enabled: false });
    try {
      const result = await rpc("ready");
      return reply(200, { enabled: result?.enabled === true });
    } catch {
      return reply(200, { enabled: false });
    }
  }
  if (!enabled) return reply(503);
  if (
    body.action !== "pay" || Object.keys(body).length !== 4 ||
    typeof body.request !== "string" || !uuid.test(body.request) ||
    (body.subject !== null &&
      (typeof body.subject !== "string" || !uuid.test(body.subject)))
  ) return reply(400);

  async function rpc(p_action: string, p_session?: unknown) {
    const response = await send(
      new URL("/rest/v1/rpc/vault_test_payment_v1", base),
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(6000),
        headers: {
          apikey: service,
          Authorization: bearer,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_store: store,
          p_request: body.request ?? null,
          p_subject: body.subject ?? null,
          p_action,
          p_session,
        }),
      },
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw Error("Order unavailable");
    }
    return response.json();
  }
  try {
    const quote = await rpc("start");
    // Both returns refresh the same server-owned order. Neither marks it paid.
    const back = new URL("http://127.0.0.1:3101/checkout");
    const url = await start(
      testKey,
      quote,
      back,
      back,
      (session) => rpc("bind", session),
    );
    return reply(200, { url });
  } catch {
    // Do not log Stripe payloads, database errors or checkout URLs.
    return reply(503);
  }
}
