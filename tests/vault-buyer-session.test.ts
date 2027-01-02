import assert from "node:assert/strict";
import { handle } from "../supabase/functions/vault-buyer-session/handler.ts";

const base = "https://wjmuqyzwccaaydpkipnb.supabase.co";
const url = base + "/functions/v1/vault-buyer-session";
const origin = "http://localhost:4107";
const hash = async (s: string) =>
  [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, "0")).join("");
const sub = crypto.randomUUID(), store = crypto.randomUUID();
const config = {
  gateway: "a".repeat(64),
  sellerUrl: base,
  storeId: store,
  publicKey: "public",
  serviceKey: "private",
  sessionConfig: JSON.stringify({
    key: "e".repeat(64),
    buyerHash: await hash(sub),
    shopHash: await hash(store),
  }),
};
const start = Date.now();
const jwt = (claims = {}) =>
  "e30." +
  btoa(
    JSON.stringify({
      iss: base + "/auth/v1",
      sub,
      exp: Math.floor(start / 1000) + 3600,
      amr: [{ method: "oauth" }],
      ...claims,
    }),
  ).replaceAll("=", "") + ".test";
const server = {
  "x-vault-gateway": config.gateway,
  authorization: "Bearer " + jwt(),
};
function fixture() {
  let now = start, active = true;
  const calls: string[] = [];
  const fake: typeof fetch = async (input, init) => {
    const path = String(input).slice(base.length);
    const headers = new Headers(init?.headers);
    calls.push(path);
    assert.equal(init?.redirect, "error");
    assert.equal(headers.has("x-vault-session"), false);
    if (path === "/rest/v1/rpc/vault_buyer_orders_v2") {
      assert.equal(headers.get("authorization"), "Bearer private");
      assert.deepEqual(await new Request(input, init).json(), {
        p_store: store,
        p_subject: sub,
        p_issuer: base + "/auth/v1",
      });
      return Response.json({
        orders: [{
          total_sen: 9350,
          state: "cancelled",
          created_at: "2026-12-30T01:00:00Z",
          currency: "MYR",
          order_id: "hidden",
          client_id: "hidden",
          tracking_no: "hidden",
          method: "delivery",
          fulfillment: "shipped",
        }],
      });
    }
    assert.equal(headers.get("authorization"), server.authorization);
    if (path === "/auth/v1/logout?scope=local") {
      active = false;
      return new Response(null, { status: 204 });
    }
    assert.equal(path, "/rest/v1/rpc/vault_buyer_identity_v1");
    return Response.json(
      active ? { subject: sub, email: "test@example.invalid" } : null,
    );
  };
  const post = (body: unknown, headers: Record<string, string>, cfg = config) =>
    handle(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      }),
      cfg,
      fake,
      () => now,
    );
  async function open() {
    const r = await post({ action: "open" }, server);
    assert.equal(r.status, 200);
    const { session, expires } = await r.json();
    assert.equal(expires, Math.floor(start / 1000) * 1000 + 900000);
    assert.ok(!session.includes(jwt()));
    return { origin, "x-vault-session": session };
  }
  return {
    post,
    open,
    calls,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

Deno.test("only the broker opens sessions, correct CORS and no client control of buyer or store", async () => {
  const { post, calls } = fixture();
  const preflight = await handle(
    new Request(url, {
      method: "OPTIONS",
      headers: { origin, "access-control-request-method": "POST" },
    }),
    config,
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(
    preflight.headers.has("access-control-allow-credentials"),
    false,
  );
  for (
    const patch of [
      { origin },
      { origin: "null" },
      { "x-vault-gateway": "wrong" },
      { authorization: "Bearer " + jwt({ sub: crypto.randomUUID() }) },
      { authorization: "Bearer " + jwt({ amr: [{ method: "password" }] }) },
    ] as Record<string, string>[]
  ) {
    assert.ok(
      [401, 403].includes(
        (await post({ action: "open" }, { ...server, ...patch })).status,
      ),
    );
  }
  assert.equal((await post({ action: "open", store }, server)).status, 400);
  assert.equal(
    (await post({ action: "open" }, server, {
      ...config,
      storeId: crypto.randomUUID(),
    })).status,
    503,
  );
  assert.equal((await post({ action: "register" }, { origin })).status, 400);
  assert.equal((await post({ action: "orders" }, { origin })).status, 401);
  assert.equal(calls.length, 0);
});

Deno.test("rechecks live identity after reload, strips personal fields and rejects replay after logout", async () => {
  const { open, post, calls } = fixture();
  const h = await open();
  for (let i = 0; i < 2; i++) {
    const res = await post({ action: "orders" }, h);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control")!, /no-store/);
    assert.equal(res.headers.has("set-cookie"), false);
    assert.deepEqual((await res.json()).orders, [{
      date: "2026-12-30T01:00:00.000Z",
      sen: 9350,
      cancelled: true,
    }]);
  }
  assert.equal((await post({ action: "logout" }, h)).status, 204);
  assert.equal((await post({ action: "orders" }, h)).status, 401);
  assert.equal(calls.filter((x) => x.endsWith("identity_v1")).length, 4);
  assert.equal(calls.filter((x) => x.endsWith("orders_v2")).length, 3);
});

Deno.test("session is limited to approved origin, shop, buyer, key and fifteen minutes", async () => {
  const { open, post, calls, advance } = fixture();
  const h = await open();
  const n = calls.length;
  const foreign = await post({ action: "orders" }, {
    ...h,
    origin: "https://vault-uat.rarebits.my",
  });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.has("access-control-allow-origin"), false);
  assert.equal(
    (await post({ action: "orders", store: "other" }, h)).status,
    400,
  );
  for (
    const patch of [{ buyerHash: "1".repeat(64) }, { key: "2".repeat(64) }]
  ) {
    const sessionConfig = JSON.stringify({
      ...JSON.parse(config.sessionConfig),
      ...patch,
    });
    assert.equal(
      (await post({ action: "orders" }, h, { ...config, sessionConfig }))
        .status,
      401,
    );
  }
  advance(900000);
  assert.equal((await post({ action: "orders" }, h)).status, 401);
  assert.equal(calls.length, n);
});
