// Private staging bridge. Only the staging server holds the gateway credential.
// Never accept a URL, RPC name, seller, buyer subject or payment action as input.
const base = "https://wjmuqyzwccaaydpkipnb.supabase.co";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
type Settings = { base: string; service: string; anon: string; gate: string; store: string };
const reply = (status: number, data?: unknown) => new Response(
  data === undefined ? null : JSON.stringify(data),
  { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
);

export async function handle(req: Request, settings: Settings, send: typeof fetch = fetch) {
  const { store, gate, service, anon } = settings;
  if (settings.base !== base || !service || !anon || service === anon ||
      !uuid.test(store) || !/^[a-f0-9]{64}$/.test(gate)) return reply(503);
  if (req.method !== "POST") return reply(405);
  if (req.headers.has("origin") || req.headers.get("x-vault-gateway") !== gate) return reply(403);
  if (req.headers.get("content-type") !== "application/json" || new URL(req.url).search || !req.body) return reply(400);
  let input;
  try {
    const reader = req.body.getReader();
    const buffer = new Uint8Array(12288);
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > buffer.length) { await reader.cancel(); return reply(413); }
      buffer.set(value, size);
      size += value.length;
    }
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, size)));
  } catch { return reply(400); }
  if (!input || input.store !== store) return reply(400);
  const { action, request, cart, linked, zone, total, recipient } = input;
  const exact = (...fields: string[]) =>
    Object.keys(input).length === fields.length + 2 && fields.every(k => Object.hasOwn(input, k));
  const call = (name: string, args: Record<string, unknown>, auth?: string) =>
    send(base + "/rest/v1/rpc/" + name, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { apikey: auth ? anon : service, Authorization: auth ?? "Bearer " + service,
        "Content-Type": "application/json" },
      body: JSON.stringify({ p_store: store, ...args }),
    });
  try {
    let response;
    if (action === "website" && exact()) {
      response = await call("vault_storefront_v1", {});
    } else {
      if (typeof request !== "string" || !uuid.test(request)) return reply(400);
      const args = { p_request: request, p_action: action };
      const review = action === "status" || action === "cancel";
      if (action === "reserve" && exact("request", "cart") && Array.isArray(cart) &&
          cart.length > 0 && cart.length <= 20) {
        response = await call("vault_checkout_quote_v1", { ...args, p_cart: cart });
      } else if (review && exact("request")) {
        response = await call("vault_checkout_quote_v1", args);
      } else if (typeof linked === "boolean" && ((review && exact("request","linked")) ||
          (action === "confirm" && exact("request","linked","zone","total","recipient") &&
            typeof zone === "string" && Number.isSafeInteger(total) && recipient))) {
        let subject = null;
        if (linked) {
          const auth = req.headers.get("x-vault-identity");
          if (!auth || !/^Bearer [^\s]+$/.test(auth)) return reply(401);
          const verified = await call("vault_buyer_identity_v1", {}, auth);
          if (!verified.ok) { await verified.body?.cancel(); return reply(verified.status >= 500 ? 503 : 401); }
          const buyer = await verified.json();
          if (!buyer || !uuid.test(buyer.subject) ||
              (action === "confirm" && (!buyer.email || buyer.email !== recipient.email))) return reply(401);
          subject = buyer.subject;
        } else if (req.headers.has("x-vault-identity")) return reply(400);
        response = await call("vault_checkout_order_v2", { ...args, p_subject: subject,
          p_zone: zone, p_expected_sen: total, p_recipient: recipient });
      } else return reply(400);
    }
    const data = await response.json();
    if (!response.ok) {
      if (action === "status" && data?.code === "P0002") return reply(200, { state: "missing" });
      if (action === "reserve" && data?.code === "P0001" &&
          ["offer changed","stock unavailable","store unavailable","missing listing"].includes(data.message)) {
        return reply(200, { state: "changed" });
      }
      return reply(503);
    }
    if (action === "website") return reply(200, data);
    const { state, expires_at, server_now, quote, order: summary, requote } = data;
    if (!["held","cancelled","expired"].includes(state) || !Number.isFinite(Date.parse(expires_at))) return reply(503);
    return reply(200, { state, expires: Date.parse(expires_at), serverNow: Date.parse(server_now),
      quote, order: summary, requote });
  } catch { return reply(503); }
}
