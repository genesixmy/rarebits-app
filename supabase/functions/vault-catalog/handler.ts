// Browser origins are intentionally local until the unpublished Preview passes 4C.3B.
// The staging gateway must also verify JWT. Origin checks alone do not authenticate callers.
const origins = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
type Params = {
  p_store: string;
  p_product: string | null;
  p_variant: string | null;
  p_after: string | null;
  p_limit: number;
};
type Read = (params: Params) => Promise<unknown>;

function parse(url: URL): Params | null {
  const q = url.searchParams;
  const allowed = ["store", "product", "variant", "after", "limit"];
  for (const key of q.keys()) {
    if (!allowed.includes(key) || q.getAll(key).length !== 1) return null;
  }
  const store = q.get("store");
  const product = q.get("product");
  const variant = q.get("variant");
  const after = q.get("after");
  const limit = q.get("limit") ?? "20";
  if (!store || !uuid.test(store) || !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)) {
    return null;
  }
  if ([product, variant, after].some((id) => id !== null && !uuid.test(id))) {
    return null;
  }
  if (variant && (product || after || q.has("limit"))) return null;
  return {
    p_store: store,
    p_product: product,
    p_variant: variant,
    p_after: after,
    p_limit: variant ? 1 : Number(limit),
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Explicit projection at both boundaries. Do not forward a raw RPC payload.
function project(value: unknown, stock: boolean) {
  if (!record(value)) throw Error();
  const {
    product_id,
    variant_id,
    price_sen,
    currency,
    available,
    availability,
    name,
    description,
    attributes,
  } = value;
  if (
    typeof product_id !== "string" || !uuid.test(product_id) ||
    typeof variant_id !== "string" || !uuid.test(variant_id) ||
    typeof price_sen !== "number" || !Number.isSafeInteger(price_sen) ||
    price_sen <= 0 || currency !== "MYR" ||
    typeof available !== "number" || !Number.isSafeInteger(available) ||
    available < 0 ||
    typeof availability !== "string" ||
    !["Available", "Sold", "Reserved", "Unavailable"].includes(availability) ||
    (available > 0) !== (availability === "Available")
  ) throw Error();
  const base = {
    product_id,
    variant_id,
    price_sen,
    currency,
    available,
    availability,
  };
  if (stock) return base;
  if (
    typeof name !== "string" ||
    (description !== null && typeof description !== "string") ||
    !record(attributes) ||
    Object.values(attributes).some((v) => typeof v !== "string")
  ) throw Error();
  return { ...base, name, description, attributes };
}

export async function handle(req: Request, read: Read): Promise<Response> {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Vary": "Origin",
  });
  const reply = (status: number, error: string) =>
    Response.json({ error }, { status, headers });
  const origin = req.headers.get("origin");
  if (origin !== null) {
    if (!origins.has(origin)) return reply(403, "forbidden");
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Expose-Headers", "Retry-After");
  }
  if (req.method === "OPTIONS") {
    headers.set(
      "Access-Control-Allow-Headers",
      "authorization, apikey, content-type, x-client-info",
    );
    headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "GET") {
    headers.set("Allow", "GET, OPTIONS");
    return reply(405, "method_not_allowed");
  }
  const url = new URL(req.url);
  if (!/^\/(?:functions\/v1\/)?vault-catalog\/?$/.test(url.pathname)) {
    return reply(404, "not_found");
  }
  const args = parse(url);
  if (!args) return reply(400, "invalid_request");
  try {
    const data = await read(args);
    if (!record(data)) throw Error();
    if (data.error === "not_found") return reply(404, "not_found");
    if (data.error === "rate_limited") {
      headers.set("Retry-After", "60");
      return reply(429, "rate_limited");
    }
    if (data.error === "invalid_request") return reply(400, "invalid_request");
    const { items, next_after } = data;
    if (
      data.error || !Array.isArray(items) || items.length > args.p_limit ||
      (next_after !== null &&
        (typeof next_after !== "string" || !uuid.test(next_after)))
    ) throw Error();
    const output = items.map((v) => project(v, args.p_variant !== null));
    if (
      args.p_variant &&
      (output.length !== 1 ||
        output[0].variant_id !== args.p_variant.toLowerCase())
    ) throw Error();
    if (
      args.p_product &&
      output.some((v) => v.product_id !== args.p_product?.toLowerCase())
    ) throw Error();
    return Response.json({ items: output, next_after }, { headers });
  } catch {
    return reply(503, "catalog_unavailable");
  }
}
