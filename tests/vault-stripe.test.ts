import Stripe from "npm:stripe@18.5.0";
import assert from "node:assert/strict";
import { handle } from "../supabase/functions/vault-stripe-test/handler.ts";
import { startTestSession } from "../supabase/functions/_shared/vault-test-session.ts";

const secret = "whsec_" + crypto.randomUUID();
const session = {
  id: "cs_test_Vault1",
  mode: "payment",
  status: "complete",
  payment_status: "paid",
  payment_intent: "pi_Example",
  currency: "myr",
  amount_total: 3100,
  metadata: { rarebits_order_id: "20000000-0000-4000-8000-000000000117" },
  livemode: false,
};
const refund = {
  id: "re_Example",
  status: "succeeded",
  payment_intent: "pi_Example",
  currency: "myr",
  amount: 500,
  object: "refund",
};
async function deliver(
  type: string,
  object: object,
  options = { tamper: false, age: 0, fail: false },
  livemode = false,
  account?: string,
) {
  const payload = JSON.stringify({
    id: "evt_test",
    account,
    livemode,
    object: "event",
    type,
    data: { object },
  });
  const header = await Stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret,
    timestamp: Math.floor(Date.now() / 1000) - options.age,
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
  });
  const calls: unknown[] = [];
  const req = new Request("https://example.invalid", {
    method: "POST",
    body: payload + (options.tamper ? " " : ""),
    headers: { "stripe-signature": header },
  });
  const reply = await handle(req, secret, (id, data) => {
    if (options.fail) throw Error("retry");
    calls.push([id, data]);
    return Promise.resolve();
  });
  return { status: reply.status, calls };
}
Deno.test("Single-store sandbox never records another merchant or a payout", async () => {
  for (
    const [type, object] of [
      ["checkout.session.completed", session],
      ["refund.updated", refund],
    ] as const
  ) {
    const result = await deliver(type, object, undefined, false, "acct_Other");
    assert.deepEqual(result, { status: 400, calls: [] });
  }
  const payout = await deliver("payout.paid", { livemode: false });
  assert.deepEqual(payout, { status: 204, calls: [] });
});

Deno.test("Stripe test signature over original bytes and paid status required", async () => {
  const kind = "checkout.session.completed";
  const ok = await deliver(kind, session);
  assert.deepEqual(ok, {
    status: 204,
    calls: [["evt_test", {
      kind: "paid",
      session_id: session.id,
      order_id: "20000000-0000-4000-8000-000000000117",
      currency: "MYR",
      payment_id: "pi_Example",
      amount_sen: 3100,
    }]],
  });
  assert.equal(
    (await deliver(kind, session, { tamper: true, age: 0, fail: false }))
      .status,
    400,
  );
  assert.equal(
    (await deliver(kind, session, { tamper: false, age: 600, fail: false }))
      .status,
    400,
  );
  assert.equal(
    (await deliver(kind, { ...session, livemode: true })).status,
    400,
  );
  assert.equal(
    (await deliver(kind, { ...session, currency: "usd" })).status,
    400,
  );
  assert.equal(
    (await deliver(kind, { ...session, payment_status: "unpaid" })).calls
      .length,
    0,
  );
  assert.equal(
    (await deliver(kind, session, { tamper: false, age: 0, fail: true }))
      .status,
    503,
  );
  assert.equal(
    (await handle(
      new Request("https://example.invalid/success"),
      secret,
      () => Promise.reject(),
    )).status,
    405,
  );
});
Deno.test("Reject inconsistent signed events and keep unmatched sessions out of the ledger", async () => {
  const kind = "checkout.session.completed";
  for (
    const patch of [
      { status: "open" },
      { id: "cs_live_wrong" },
      { id: null },
      { metadata: { rarebits_order_id: "bad" } },
      { payment_intent: "pi_" },
      { amount_total: 0 },
      { amount_total: 9.9 },
    ]
  ) {
    assert.deepEqual(await deliver(kind, { ...session, ...patch }), {
      status: 400,
      calls: [],
    });
  }
  assert.deepEqual(await deliver(kind, { ...session, metadata: {} }), {
    status: 204,
    calls: [],
  });
  assert.equal(
    (await deliver("checkout.session.expired", {
      ...session,
      status: "expired",
    })).status,
    400,
  );
  assert.equal(
    (await deliver("refund.updated", { ...refund, id: "re_" })).status,
    400,
  );
  assert.equal(
    (await deliver("checkout.session.async_payment_succeeded", session)).calls
      .length,
    1,
  );
  const req = new Request("https://example.invalid", {
    method: "POST",
    body: "{}",
    headers: { "stripe-signature": "invalid" },
  });
  assert.equal(
    (await handle(req.clone(), "", () => Promise.reject())).status,
    503,
  );
  assert.equal((await handle(req, secret, () => Promise.reject())).status, 400);
});
Deno.test("An expired unpaid session forwards the release event", async () => {
  assert.deepEqual(
    (await deliver("checkout.session.expired", {
      ...session,
      status: "expired",
      payment_status: "unpaid",
    })).calls,
    [["evt_test", {
      kind: "expired",
      session_id: session.id,
      order_id: "20000000-0000-4000-8000-000000000117",
    }]],
  );
});
Deno.test("Refund needs a signed sandbox event and a matching object", async () => {
  const rejected = { status: 400, calls: [] };
  assert.deepEqual(
    await deliver("refund.created", refund, undefined, true),
    rejected,
  );
  for (const patch of [{ livemode: true }, { object: "charge" }]) {
    assert.deepEqual(
      await deliver("refund.updated", { ...refund, ...patch }),
      rejected,
    );
  }
  assert.deepEqual(
    await deliver("checkout.session.completed", {
      ...session,
      livemode: undefined,
    }),
    rejected,
  );
});
Deno.test("Only succeeded refunds are forwarded for both event types", async () => {
  for (const type of ["refund.created", "refund.updated"]) {
    for (const status of ["pending", "requires_action", "failed", "canceled"]) {
      assert.deepEqual(await deliver(type, { ...refund, status }), {
        status: 204,
        calls: [],
      });
    }
    assert.deepEqual(await deliver(type, refund), {
      status: 204,
      calls: [["evt_test", {
        kind: "refund",
        payment_id: "pi_Example",
        refund_id: refund.id,
        currency: "MYR",
        amount_sen: 500,
      }]],
    });
  }
});
Deno.test("Test session uses immutable quote, cannot redirect until binding succeeds", async () => {
  const quote = {
    order_id: "20000000-0000-4000-8000-000000000117",
    amount_sen: 3100,
    state: "held",
    currency: "MYR" as const,
    session_deadline: Math.floor(Date.now() / 1000) + 1850,
  };
  const url = new URL("https://example.invalid/return");
  const mock = () =>
    ({
      create: (
        params: Stripe.Checkout.SessionCreateParams,
        opts: Stripe.RequestOptions,
      ) => {
        assert.equal(params.expires_at, quote.session_deadline);
        assert.equal(
          opts.idempotencyKey,
          "vault-test-20000000-0000-4000-8000-000000000117",
        );
        assert.equal(params.line_items?.[0].price_data?.unit_amount, 3100);
        return Promise.resolve({
          ...session,
          status: "open",
          payment_status: "unpaid",
          expires_at: quote.session_deadline,
          url: "https://checkout.stripe.com/testing",
        });
      },
    }) as unknown as Stripe.Checkout.SessionsResource;
  await assert.rejects(
    startTestSession(
      "sk_live_invalid",
      quote,
      url,
      url,
      () => Promise.resolve(quote),
      mock,
    ),
  );
  await assert.rejects(
    startTestSession(
      "sk_test_fake",
      quote,
      url,
      url,
      () => Promise.reject(Error("cannot bind")),
      mock,
    ),
    /cannot bind/,
  );
  assert.equal(
    await startTestSession(
      "sk_test_fake",
      quote,
      url,
      url,
      () => Promise.resolve(quote),
      mock,
    ),
    "https://checkout.stripe.com/testing",
  );
});
