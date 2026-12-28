import { handle } from "../supabase/functions/vault-catalog/handler.ts";
const id = "10000000-0000-4000-8000-000000000001";
const url = "http://localhost/vault-catalog?store=" + id;
const origin = "http://localhost:3000";
const item = {
  product_id: id,
  variant_id: id,
  price_sen: 12500,
  currency: "MYR",
  available: 1,
  availability: "Available",
  name: "Robot",
  attributes: { Type: "A" },
  description: null,
  cost_price: 22,
  group_images: [],
  variant_images: [],
};
function check(value: unknown) {
  if (!value) throw Error("Check failed");
}

Deno.test("Reject invalid inputs, methods and remote origins without an RPC", async () => {
  let calls = 0;
  const read = () => {
    calls++;
    return Promise.resolve(null);
  };
  for (
    const suffix of [
      "&limit=0",
      "&limit=51",
      "&limit=01",
      "&limit=1e2",
      "&store=" + id,
      "&product=x",
      "&variant=" + id + "&limit=1",
      "&after=",
      "&user_id=" + id,
      "&variant=" + id + "&product=" + id,
    ]
  ) {
    check((await handle(new Request(url + suffix), read)).status === 400);
  }
  check(
    (await handle(new Request(url, { method: "POST" }), read)).status === 405,
  );
  check(
    (await handle(
      new Request(url, { headers: { origin: "https://vault.genesix.my" } }),
      read,
    )).status === 403,
  );
  const pre = await handle(
    new Request(url, { method: "OPTIONS", headers: { origin } }),
    read,
  );
  check(
    pre.status === 204 &&
      pre.headers.get("access-control-allow-origin") === origin && calls === 0,
  );
});

Deno.test("Catalogue and product use the fixed projection, stock omits content", async () => {
  for (
    const suffix of [
      "",
      "&product=" + id + "&after=" + id + "&limit=3",
      "&variant=" + id,
    ]
  ) {
    const stock = suffix.startsWith("&variant");
    const response = await handle(
      new Request(url + suffix, { headers: { origin } }),
      (args) => {
        check(
          args.p_limit === (stock ? 1 : suffix ? 3 : 20) && args.p_store === id,
        );
        check(
          !suffix || stock || (args.p_product === id && args.p_after === id),
        );
        return Promise.resolve({
          items: [item],
          next_after: null,
          private: true,
        });
      },
    );
    check(
      response.status === 200 &&
        response.headers.get("cache-control")?.includes("no-store"),
    );
    const data = await response.json();
    check(
      !("private" in data) && !("cost_price" in data.items[0]) &&
        ("name" in data.items[0]) !== stock,
    );
  }
});

Deno.test("Limit, missing product and internal errors are distinct and redacted", async () => {
  const req = new Request(url);
  const limit = await handle(
    req,
    () => Promise.resolve({ error: "rate_limited" }),
  );
  check(limit.status === 429 && limit.headers.get("retry-after") === "60");
  check(
    (await handle(req, () => Promise.resolve({ error: "not_found" })))
      .status === 404,
  );
  for (
    const fn of [
      () => Promise.reject(Error("PRIVATE")),
      () =>
        Promise.resolve({
          items: [{ ...item, availability: "Sold" }],
          next_after: null,
        }),
      () => Promise.resolve({ error: "PRIVATE" }),
    ]
  ) {
    const response = await handle(req, fn);
    check(
      response.status === 503 && !(await response.text()).includes("PRIVATE"),
    );
  }
});

Deno.test("Photo IDs only, group cover, variant override and fallback", async () => {
  const a = "a".repeat(64), b = "b".repeat(64);
  for (const photos of [[], [b]]) {
    const r = await handle(
      new Request(url),
      () =>
        Promise.resolve({
          items: [{ ...item, group_images: [a], variant_images: photos }],
          next_after: null,
        }),
    );
    const data = (await r.json()).items[0];
    check(data.cover_id === a && data.images[0] === (photos.length ? b : a));
  }
  const bad = await handle(
    new Request(url),
    () =>
      Promise.resolve({
        items: [{ ...item, variant_images: ["https://invalid.invalid"] }],
        next_after: null,
      }),
  );
  check(bad.status === 503);
});
Deno.test("Image reads reject unsafe paths, redirects and changed media", async () => {
  const photo = "d".repeat(64);
  const req = new Request(url + "&variant=" + id + "&image=" + photo);
  const meta = {
    id: photo,
    path: id + "/test.png",
    mime: "image/png",
    etag: "c".repeat(32),
  };
  const read = () => Promise.resolve(meta);
  const ok = {
    "content-type": "image/png",
    "content-length": "3",
    etag: '"' + meta.etag + '"',
    "x-private": "test",
  };
  const bytes = () => Promise.resolve(new Response("123", { headers: ok }));
  check(
    (await handle(new Request(url + "&image=" + photo), read, bytes)).status ===
      400,
  );
  check(
    (await handle(
      req,
      () => Promise.resolve({ ...meta, path: "../test.png" }),
      bytes,
    )).status === 503,
  );
  for (
    const obj of [
      new Response(null, { status: 302 }),
      new Response("123", { headers: { ...ok, etag: "changed" } }),
      new Response("123", { headers: { ...ok, "content-type": "text/html" } }),
    ]
  ) {
    check((await handle(req, read, () => Promise.resolve(obj))).status === 404);
  }
  const response = await handle(req, read, bytes);
  check(
    response.status === 200 && !response.headers.has("x-private") &&
      response.headers.get("cache-control")?.includes("no-store"),
  );
  check(await response.text() === "123");
});
