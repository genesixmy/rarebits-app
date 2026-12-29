import assert from "node:assert/strict";
import { handle } from "../supabase/functions/vault-buyer/handler.ts";

const config = {
  sellerUrl: "https://wjmuqyzwccaaydpkipnb.supabase.co",
  serviceKey: "synthetic-private",
  publicKey: "buyer-public",
  buyerRef: "b".repeat(20),
};
const store = "30000000-0000-4000-8000-000000000001";
const subject = "40000000-0000-4000-8000-000000000001";
const user = {
  id: subject,
  role: "authenticated",
  email: "verified@example.invalid",
  email_confirmed_at: "2026-12-29T00:00:00Z",
  phone: "60123456789",
  user_metadata: {
    phone_confirmed_at: "untrusted",
    email: "other@example.invalid",
  },
};
const registration = { action: "register", name: "New", store };
const accept = { action: "accept", token: "a".repeat(64), store };

async function simulate(
  body: unknown,
  options: {
    profile?: unknown;
    settings?: typeof config;
    origin?: string;
    authStatus?: number;
    rpcStatus?: number;
  } = {},
) {
  const request = new Request("https://example.invalid/vault-buyer", {
    method: "POST",
    headers: {
      authorization: "Bearer session",
      "content-type": "application/json",
      origin: options.origin ?? "http://localhost:3000",
    },
    body: JSON.stringify(body),
  });
  const calls: {
    url: string;
    headers: Headers;
    data: Record<string, string | null>;
  }[] = [];
  const send: typeof fetch = (url, init) => {
    const data = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    calls.push({ url: String(url), headers: new Headers(init?.headers), data });
    assert.equal(init?.redirect, "error");
    if (calls.length === 1) {
      return Promise.resolve(
        Response.json(options.profile ?? user, {
          status: options.authStatus ?? 200,
        }),
      );
    }
    const result = String(url).endsWith("orders_v1")
      ? {
        orders: [{
          order_id: "test",
          state: "paid",
          client_id: "hidden",
          invoice_id: "hidden",
        }],
      }
      : { state: "linked", seller_id: "hidden" };
    return Promise.resolve(
      Response.json(result, { status: options.rpcStatus ?? 200 }),
    );
  };
  const res = await handle(request, options.settings ?? config, send);
  assert.equal(res.headers.get("cache-control"), "no-store");
  return { status: res.status, text: await res.text(), calls };
}

Deno.test("Only verified Auth fields cross the identity boundary", async () => {
  const { status, text, calls } = await simulate(accept);
  assert.equal(status, 200);
  assert.deepEqual(JSON.parse(text), { state: "linked" });
  assert.equal(
    calls[0].url,
    "https://" + config.buyerRef + ".supabase.co/auth/v1/user",
  );
  assert.equal(calls[0].headers.get("authorization"), "Bearer session");
  assert.equal(calls[0].headers.get("apikey"), config.publicKey);
  assert.equal(
    calls[1].headers.get("authorization"),
    "Bearer " + config.serviceKey,
  );
  assert.equal(calls[1].url, config.sellerUrl + "/rest/v1/rpc/vault_buyer_v1");
  assert.deepEqual(calls[1].data, {
    p_store: store,
    p_issuer: "https://" + config.buyerRef + ".supabase.co/auth/v1",
    p_subject: subject,
    p_verified_email: user.email,
    p_verified_phone: null,
    p_token: accept.token,
    p_name: null,
  });
  const phone = await simulate(registration, {
    profile: {
      ...user,
      email_confirmed_at: null,
      phone_confirmed_at: "2026-12-29T00:00:00Z",
    },
  });
  assert.equal(phone.calls[1].data.p_verified_phone, "+60123456789");
  assert.equal(phone.calls[1].data.p_verified_email, null);
});

Deno.test("Buyer token, seller project and registration claims are isolated", async () => {
  for (
    const body of [
      { ...registration, phone: "123" },
      { ...accept, user_id: subject },
      { ...accept, token: "bad" },
      { store, action: "orders", p_request: store },
    ]
  ) {
    assert.equal((await simulate(body)).calls.length, 0);
  }
  assert.equal(
    (await simulate(accept, { origin: "https://vault.genesix.my" })).calls
      .length,
    0,
  );
  for (const buyerRef of ["", "wjmuqyzwccaaydpkipnb"]) {
    assert.equal(
      (await simulate(accept, { settings: { ...config, buyerRef } })).calls
        .length,
      0,
    );
  }
  assert.equal((await simulate(accept, { authStatus: 401 })).status, 401);
  for (
    const profile of [{ ...user, is_anonymous: true }, {
      ...user,
      email_confirmed_at: null,
    }, { ...user, role: "service_role" }]
  ) {
    const result = await simulate(accept, { profile });
    assert.equal(result.calls.length, 1);
    assert.ok([401, 403].includes(result.status));
  }
  assert.equal((await simulate(accept, { rpcStatus: 400 })).text, "");
});

Deno.test("History response omits seller internals and checkout request capability", async () => {
  const { calls, text } = await simulate({ action: "orders", store });
  assert.equal(
    calls[1].url,
    config.sellerUrl + "/rest/v1/rpc/vault_buyer_orders_v1",
  );
  assert.deepEqual(Object.keys(calls[1].data).sort(), [
    "p_issuer",
    "p_store",
    "p_subject",
  ]);
  assert.deepEqual(JSON.parse(text), {
    orders: [{ order_id: "test", state: "paid" }],
  });
});
