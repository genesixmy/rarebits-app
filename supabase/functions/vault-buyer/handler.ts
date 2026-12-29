// Only the configured buyer Auth project may assert a subject or verified
// contact. No user_metadata, caller-supplied IDs or seller sessions.
export type Settings = {
  sellerUrl: string;
  serviceKey: string;
  buyerRef: string;
  publicKey: string;
};
const staging = "https://wjmuqyzwccaaydpkipnb.supabase.co";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const origins = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);

export async function handle(
  req: Request,
  config: Settings,
  send: typeof fetch = fetch,
) {
  const origin = req.headers.get("origin");
  const headers = new Headers({
    "cache-control": "no-store",
    "vary": "Origin",
    "content-type": "application/json",
  });
  const reply = (status: number, data?: unknown) =>
    new Response(data ? JSON.stringify(data) : null, { status, headers });
  if (origin) {
    if (!origins.has(origin)) return reply(403);
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-headers", "authorization,content-type");
    headers.set("access-control-allow-methods", "POST, OPTIONS");
  }
  if (req.method === "OPTIONS") return reply(204);
  if (req.method !== "POST") return reply(405);
  const { sellerUrl, serviceKey, buyerRef, publicKey } = config;
  if (
    sellerUrl !== staging || !serviceKey || !publicKey ||
    !/^[a-z0-9]{20}$/.test(buyerRef)
  ) return reply(503);
  const buyerUrl = "https://" + buyerRef + ".supabase.co";
  if (buyerUrl === sellerUrl || publicKey === serviceKey) return reply(503);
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
    typeof store !== "string" || !uuid.test(store) ||
    Object.keys(body).some((key) => !allowed.includes(key)) ||
    (action === "accept" &&
      (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))) ||
    (action === "register" &&
      (typeof name !== "string" || !name.trim() || name.length > 120))
  ) return reply(400);
  try {
    const check = await send(buyerUrl + "/auth/v1/user", {
      headers: { authorization: auth, apikey: publicKey },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!check.ok) {
      await check.body?.cancel();
      return reply(check.status >= 500 ? 503 : 401);
    }
    const user = await check.json();
    if (
      !uuid.test(user.id) || user.role !== "authenticated" || user.is_anonymous
    ) return reply(401);
    const mail = user.email_confirmed_at && user.email ? user.email : null;
    const phone = user.phone_confirmed_at && user.phone
      ? "+" + user.phone.replace(/^\+/, "")
      : null;
    if (!mail && !phone) return reply(403);
    const base = {
      p_store: store,
      p_issuer: buyerUrl + "/auth/v1",
      p_subject: user.id,
    };
    const orders = action === "orders";
    const rpc = orders ? "vault_buyer_orders_v1" : "vault_buyer_v1";
    const args = orders ? base : {
      ...base,
      p_name: name?.trim() ?? null,
      p_verified_email: mail,
      p_verified_phone: phone,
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
      await res.body?.cancel();
      return reply(res.status >= 500 ? 503 : 409);
    }
    const result = await res.json();
    if (!orders) {
      if (result.state === "verification_required") return reply(409);
      return result.state === "linked"
        ? reply(200, { state: "linked" })
        : reply(503);
    }
    // Only the limited buyer summary may leave this service.
    const list = result.orders.map((
      {
        order_id,
        created_at,
        currency,
        total_sen,
        refunded_sen,
        method,
        state,
      }: Record<string, unknown>,
    ) => ({
      order_id,
      created_at,
      currency,
      total_sen,
      refunded_sen,
      method,
      state,
    }));
    return reply(200, { orders: list });
  } catch {
    return reply(503);
  }
}
