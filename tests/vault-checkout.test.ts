import assert from "node:assert/strict";
import { handle } from "../supabase/functions/vault-checkout-test/handler.ts";
import { startTestSession } from "../supabase/functions/_shared/vault-test-session.ts";

const config = {
  base: "https://wjmuqyzwccaaydpkipnb.supabase.co",
  store: crypto.randomUUID(),
  gate: "a".repeat(64),
  service: "mock-server",
  webhookConfigured: true,
  testKey: "sk_test_" + "a".repeat(20),
};
const token = "test." +
  btoa(JSON.stringify({ role: "service_role", ref: "wjmuqyzwccaaydpkipnb" })) +
  ".fixture";
const payload = {
  store: config.store,
  request: crypto.randomUUID(),
  subject: null,
  action: "pay",
};
function post(body: object, headers: Record<string, string> = {}) {
  return new Request("https://example.invalid", {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      authorization: "Bearer " + token,
      "x-vault-gateway": config.gate,
      "content-type": "application/json",
      ...headers,
    },
  });
}

Deno.test("Reject browser, foreign shop, injected totals, non-staging and non-test keys", async () => {
  const noRpc = () => {
    throw Error("unexpected RPC");
  };
  const cases: Record<string, string>[] = [{
    origin: "https://example.invalid",
  }, {
    authorization: "Bearer buyer",
  }, { "x-vault-gateway": "other" }];
  for (const headers of cases) {
    assert.equal(
      (await handle(
        post(payload, headers),
        config,
        noRpc,
      )).status,
      403,
    );
  }
  for (
    const body of [
      { ...payload, total: 1 },
      { ...payload, application_fee_amount: 1 },
      { ...payload, transfer_data: { destination: "other" } },
      { ...payload, action: "refund" },
      { ...payload, action: "payout" },
      { ...payload, store: crypto.randomUUID() },
      { ...payload, request: null },
      { ...payload, subject: "buyer" },
    ]
  ) {
    assert.equal((await handle(post(body), config, noRpc)).status, 400);
  }
  assert.equal(
    (await handle(
      post(payload),
      { ...config, webhookConfigured: false },
      noRpc,
    )).status,
    503,
  );
  for (const testKey of ["", "sk_live_invalid", "pk_test_invalid"]) {
    const ctx = { ...config, testKey };
    assert.equal((await handle(post(payload), ctx, noRpc)).status, 503);
    assert.deepEqual(
      await (await handle(
        post({ store: config.store, action: "ready" }),
        ctx,
        noRpc,
      )).json(),
      { enabled: false },
    );
  }
  assert.equal(
    (await handle(
      post(payload),
      { ...config, base: "https://example.invalid" },
      noRpc,
    )).status,
    503,
  );
});

Deno.test("Readiness requires explicit demo approval and fails closed", async () => {
  const ready = { store: config.store, action: "ready" };
  for (const enabled of [true, false, "true", null]) {
    const calls: unknown[] = [];
    const result = await handle(post(ready), config, (_, init) => {
      calls.push(JSON.parse(String(init?.body)));
      return Promise.resolve(Response.json({ enabled }));
    });
    assert.deepEqual(calls, [{
      p_store: config.store,
      p_request: null,
      p_subject: null,
      p_action: "ready",
    }]);
    assert.deepEqual(await result.json(), { enabled: enabled === true });
  }
  const offline = await handle(
    post(ready),
    config,
    () => Promise.resolve(new Response(null, { status: 503 })),
  );
  assert.deepEqual(await offline.json(), { enabled: false });
});

Deno.test("Checkout returns the hosted URL only after binding. Retries retrieve a matching open test session", async () => {
  const quote = {
    order_id: String(crypto.randomUUID()),
    amount_sen: 9350,
    state: "held",
    currency: "MYR" as const,
    session_deadline: Math.floor(Date.now() / 1000) + 1850,
    session_id: null as string | null,
  };
  const session = {
    id: "cs_test_abc",
    livemode: false,
    status: "open",
    mode: "payment",
    currency: "myr",
    payment_status: "unpaid",
    metadata: { rarebits_order_id: quote.order_id },
    amount_total: 9350,
    expires_at: quote.session_deadline,
    url: "https://checkout.stripe.com/c/pay/cs_test_abc",
  };
  let allowBind = false;
  const calls: string[] = [];
  const rpc: typeof fetch = (url, opts) => {
    assert.equal(
      String(url),
      config.base + "/rest/v1/rpc/vault_test_payment_v1",
    );
    assert.equal(
      new Headers(opts?.headers).get("authorization"),
      "Bearer " + token,
    );
    const body = JSON.parse(String(opts?.body));
    assert.equal(body.p_subject, null);
    assert.equal(body.p_request, payload.request);
    calls.push(body.p_action);
    if (body.p_action === "bind") {
      assert.equal(body.p_session.session_id, session.id);
      if (!allowBind) {
        return Promise.resolve(new Response("private", { status: 409 }));
      }
      quote.session_id = session.id;
    }
    return Promise.resolve(Response.json(quote));
  };
  let response = { ...session };
  const start: typeof startTestSession = (key, q, success, cancel, bind) => {
    assert.equal(success.href, "http://127.0.0.1:3101/checkout");
    assert.equal(success.href, cancel.href);
    return startTestSession(key, q, success, cancel, bind, () =>
      ({
        create: (params: Record<string, unknown>, options: object) => {
          // No platform fee, transfer destination or connected-account override.
          assert.deepEqual(Object.keys(params).sort(), [
            "cancel_url",
            "expires_at",
            "line_items",
            "metadata",
            "mode",
            "payment_method_types",
            "success_url",
          ]);
          assert.deepEqual(options, {
            idempotencyKey: "vault-test-" + quote.order_id,
          });
          calls.push("create");
          return Promise.resolve(response);
        },
        retrieve: () => {
          calls.push("retrieve");
          return Promise.resolve(response);
        },
      }) as unknown as ReturnType<
        NonNullable<Parameters<typeof startTestSession>[5]>
      >);
  };
  const run = () => handle(post(payload), config, rpc, start);
  const failed = await run();
  assert.equal(failed.status, 503);
  assert.equal(await failed.text(), "");
  allowBind = true;
  assert.deepEqual(await (await run()).json(), { url: session.url });
  assert.deepEqual(await (await run()).json(), { url: session.url });
  assert.deepEqual(calls, [
    "start",
    "create",
    "bind",
    "start",
    "create",
    "bind",
    "start",
    "retrieve",
    "bind",
  ]);
  for (
    const patch of [
      { id: "cs_test_other" },
      { livemode: true },
      { url: "https://checkout.stripe.com.example.invalid" },
      { status: "complete" },
      { payment_status: "paid" },
      { currency: "usd" },
      { metadata: { rarebits_order_id: "other" } },
      { amount_total: 1 },
      { expires_at: 1 },
    ]
  ) {
    response = { ...session, ...patch };
    assert.equal((await run()).status, 503);
    assert.equal(calls.at(-1), "retrieve");
  }
});
