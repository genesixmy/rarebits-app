import Stripe from "npm:stripe@18.5.0";

// Server use only. The caller owns the authenticated buyer, the trusted quote,
// the fixed return URLs and the checkout request. Never accept a browser quote.
type Quote = {
  order_id: string;
  session_deadline: number;
  amount_sen: number;
  currency: "MYR";
  state: string;
};
type Bind = (
  session: {
    order_id: string;
    session_id: string;
    amount_sen: number;
    currency: "MYR";
    expires_at: number;
  },
) => Promise<Quote>;

export async function startTestSession(
  key: string,
  quote: Quote,
  success: URL,
  cancel: URL,
  bind: Bind,
  client = (key: string) =>
    new Stripe(key, { httpClient: Stripe.createFetchHttpClient() }).checkout
      .sessions,
) {
  if (
    !key.startsWith("sk_test_") || quote.state !== "held" ||
    quote.currency !== "MYR" ||
    !Number.isSafeInteger(quote.session_deadline) ||
    !Number.isSafeInteger(quote.amount_sen) || quote.amount_sen < 1 ||
    success.protocol !== "https:" || success.origin !== cancel.origin
  ) throw Error("Invalid test checkout");
  const api = client(key);
  // Use the order timestamp so retries have an identical provider payload.
  const session = await api.create({
    mode: "payment",
    payment_method_types: ["card"],
    success_url: success.href,
    cancel_url: cancel.href,
    metadata: { rarebits_order_id: quote.order_id },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "myr",
        unit_amount: quote.amount_sen,
        product_data: { name: "Vault" },
      },
    }],
    expires_at: quote.session_deadline,
  }, { idempotencyKey: "vault-test-" + quote.order_id });
  if (
    session.livemode !== false || !session.id.startsWith("cs_test_") ||
    session.amount_total !== quote.amount_sen ||
    session.currency !== "myr" || !session.url ||
    new URL(session.url).origin !== "https://checkout.stripe.com"
  ) throw Error("Unexpected session");
  const bound = await bind({
    order_id: quote.order_id,
    session_id: session.id,
    amount_sen: session.amount_total,
    currency: "MYR",
    expires_at: session.expires_at,
  });
  if (
    bound.state !== "held" || bound.order_id !== quote.order_id ||
    bound.amount_sen !== quote.amount_sen
  ) throw Error("Inactive checkout");
  return session.url;
}
