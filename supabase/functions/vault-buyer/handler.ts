// Staging only. Require the local server credential as well as an active
// verified OTP session. Neither caller-supplied IDs nor raw browser JWTs suffice.
export type Settings = {
  sellerUrl: string;
  serviceKey: string;
  publicKey: string;
  gateway: string;
  storeId: string;
  // Injected only by a trusted server adapter. The single-store staging
  // entry point never reads routing information from request headers/body.
  domain?: { hostname: string; revision: number };
};
const staging = "https://wjmuqyzwccaaydpkipnb.supabase.co";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export async function handle(
  req: Request,
  config: Settings,
  send: typeof fetch = fetch,
) {
  const headers = { "cache-control": "no-store", "content-type": "application/json" };
  const reply = (status: number, data?: unknown) =>
    new Response(data ? JSON.stringify(data) : null, { status, headers });
  if (req.headers.has("origin")) return reply(403);
  if (req.method !== "POST") return reply(405);
  const { sellerUrl, serviceKey, publicKey, gateway, storeId, domain } = config;
  if (domain !== undefined && (
    !domain || typeof domain.hostname !== "string" || domain.hostname.length > 253 ||
    !domain.hostname.endsWith(".test") ||
    !domain.hostname.split(".").every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) ||
    !Number.isSafeInteger(domain.revision) || domain.revision < 1
  )) return reply(503);
  if (sellerUrl !== staging || !serviceKey || !publicKey || serviceKey === publicKey ||
      !uuid.test(storeId) || !/^[a-f0-9]{64}$/.test(gateway)) return reply(503);
  if (req.headers.get("x-vault-gateway") !== gateway) return reply(403);
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer [^\s]+$/.test(auth)) return reply(401);
  if (
    req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    new URL(req.url).search
  ) return reply(400);
  let body;
  try {
    if (!req.body) return reply(400);
    const reader = req.body.getReader();
    const bytes = new Uint8Array(2048);
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        await reader.cancel();
        return reply(413);
      }
      bytes.set(value, length);
      length += value.length;
    }
    body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
  } catch {
    return reply(400);
  }
  const { action, store, token, name } = body ?? {};
  const allowed = ["action", "store"];
  if (action === "accept") allowed.push("token");
  else if (action === "register") allowed.push("name");
  else if (action !== "orders") return reply(400);
  if (
    store !== storeId ||
    Object.keys(body).some((key) => !allowed.includes(key)) ||
    (action === "accept" &&
      (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))) ||
    (action === "register" &&
      (typeof name !== "string" || !name.trim() || name.length > 120 || /[\x00-\x1f]/.test(name)))
  ) return reply(400);
  try {
    const check = await send(staging + "/rest/v1/rpc/vault_buyer_identity_v1", {
      method: "POST", body: JSON.stringify({ p_store: store }),
      headers: { authorization: auth, apikey: publicKey, "content-type": "application/json" },
      redirect: "error", signal: AbortSignal.timeout(6000),
    });
    if (!check.ok) {
      await check.body?.cancel();
      return reply(check.status >= 500 || check.status === 404 ? 503 : 401);
    }
    const identity = await check.json();
    if (!identity || !uuid.test(identity.subject) || typeof identity.email !== "string" ||
        !identity.email.trim()) return reply(401);
    const base = {
      p_store: store, p_issuer: staging + "/auth/v1", p_subject: identity.subject,
      ...(domain && { p_hostname: domain.hostname, p_revision: domain.revision }),
    };
    const orders = action === "orders";
    const rpc = orders ? "vault_buyer_orders_v2" : "vault_buyer_v2";
    const args = orders ? base : {
      ...base,
      p_name: name?.trim() ?? null,
      p_verified_email: identity.email,
      p_verified_phone: null,
      p_token: token ?? null,
    };
    const res = await send(sellerUrl + "/rest/v1/rpc/" + rpc, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        "content-type": "application/json",
        apikey: serviceKey,
        authorization: "Bearer " + serviceKey,
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) {
      // PostgREST reports SELECT INTO STRICT with no match as HTTP 500.
      // A missing buyer or spent invitation is an expected conflict.
      if (res.status === 500 && (orders || action === "accept")) {
        const error = await res.json().catch(() => null);
        return reply(error?.code === "P0002" ? 409 : 503);
      }
      await res.body?.cancel();
      return reply(res.status >= 500 ? 503 : 409);
    }
    const result = await res.json();
    if (!orders) {
      if (result.state === "pending_approval") return reply(202, { state: "pending_approval" });
      if (result.state === "verification_required") return reply(409);
      return result.state === "linked"
        ? reply(200, { state: "linked" })
        : reply(503);
    }
    // Only the limited buyer summary may leave this service.
    if (!Array.isArray(result.orders) || result.orders.length > 50) return reply(503);
    const list = result.orders.map((
      {
        order_id,
        created_at,
        currency,
        total_sen,
        refunded_sen,
        method,
        state,
        fulfillment,
        courier,
        tracking_no,
      }: Record<string, unknown>,
    ) => ({
      order_id,
      created_at,
      currency,
      total_sen,
      refunded_sen,
      method,
      state,
      fulfillment,
      ...(method === "delivery" && ["shipped","delivered","returned"].includes(String(fulfillment))
        ? { courier, tracking_no } : {}),
    }));
    return reply(200, { orders: list });
  } catch {
    return reply(503);
  }
}
