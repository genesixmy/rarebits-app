import { Buffer } from "node:buffer";
import Stripe from "npm:stripe@18.5.0";

const cryptoProvider = Stripe.createSubtleCryptoProvider();
const maxBytes = 256 * 1024;
type Payload = Record<string, string | number>;
type PostEvent = (id: string, payload: Payload) => Promise<void>;

// Test account only. This endpoint never accepts a browser's payment assertion.
export async function handle(
  request: Request,
  secret: string,
  post: PostEvent,
) {
  const reply = (status: number) =>
    new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (request.method !== "POST") return reply(405);
  if (request.headers.has("origin") || new URL(request.url).search) {
    return reply(400);
  }
  if (!/^whsec_[a-zA-Z0-9_-]{16,}$/.test(secret)) return reply(503);
  const signature = request.headers.get("stripe-signature");
  if (!signature || !request.body) return reply(400);
  if (Number(request.headers.get("content-length")) > maxBytes) {
    return reply(413);
  }
  let event: Stripe.Event;
  try {
    const reader = request.body.getReader();
    const input = new Uint8Array(maxBytes);
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > maxBytes) {
        await reader.cancel();
        return reply(413);
      }
      input.set(value, size);
      size += value.length;
    }
    event = await Stripe.webhooks.constructEventAsync(
      Buffer.from(input.buffer, 0, size),
      signature,
      secret,
      300,
      cryptoProvider,
    );
  } catch {
    return reply(400);
  }
  if (
    !event || !/^evt_[A-Za-z0-9]{1,160}$/.test(event.id) ||
    event.livemode !== false || event.account ||
    typeof event.data?.object !== "object" ||
    !event.data?.object
  ) return reply(400);
  // Stripe Refund snapshots omit livemode. The signed event must still be
  // sandbox-only, and any nested mode must agree with the event.
  const snapshot = event.data.object;
  const isRefund = event.type === "refund.created" ||
    event.type === "refund.updated";
  if (isRefund && snapshot.object !== "refund") return reply(400);
  if ("livemode" in snapshot ? snapshot.livemode !== false : !isRefund) {
    return reply(400);
  }
  let payload: Payload;
  switch (event.type) {
    case "checkout.session.expired":
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      const order = session.metadata?.rarebits_order_id;
      if (!order) return reply(204);
      if (
        session.mode !== "payment" ||
        !/^cs_test_[a-zA-Z0-9]{1,160}$/.test(session.id) ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(order)
      ) {
        return reply(400);
      }
      payload = { order_id: order, session_id: session.id, kind: "expired" };
      if (event.type !== "checkout.session.expired") {
        if (session.payment_status !== "paid") return reply(204);
        if (
          session.status !== "complete" ||
          typeof session.payment_intent !== "string" ||
          !/^pi_[A-Za-z0-9]{1,160}$/.test(session.payment_intent) ||
          session.currency !== "myr" ||
          !Number.isSafeInteger(session.amount_total) ||
          !session.amount_total || session.amount_total < 1
        ) return reply(400);
        payload = {
          ...payload,
          kind: "paid",
          payment_id: session.payment_intent,
          amount_sen: session.amount_total,
          currency: "MYR",
        };
      } else if (
        session.status !== "expired" || session.payment_status !== "unpaid"
      ) return reply(400);
      break;
    }
    case "refund.created":
    case "refund.updated": {
      const refund = event.data.object;
      if (refund.status !== "succeeded") return reply(204);
      if (
        typeof refund.payment_intent !== "string" ||
        !/^pi_[A-Za-z0-9]{1,160}$/.test(refund.payment_intent) ||
        !/^re_[A-Za-z0-9]{1,160}$/.test(refund.id) ||
        refund.currency !== "myr" ||
        !Number.isSafeInteger(refund.amount) || refund.amount < 1
      ) return reply(400);
      payload = {
        kind: "refund",
        refund_id: refund.id,
        payment_id: refund.payment_intent,
        amount_sen: refund.amount,
        currency: "MYR",
      };
      break;
    }
    default:
      return reply(204);
  }
  try {
    await post(event.id, payload);
    return reply(204);
  } catch {
    // Retryable, including delivery before the session has been bound.
    return reply(503);
  }
}
