import { handle } from "./handler.ts";

const base = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const store = Deno.env.get("VAULT_BUYER_STORE");
const secret = Deno.env.get("VAULT_STRIPE_TEST_WEBHOOK_SECRET");

Deno.serve((request) => {
  if (
    !base || !key || !secret || !store ||
    base !== "https://wjmuqyzwccaaydpkipnb.supabase.co"
  ) {
    return new Response(null, { status: 503 });
  }
  return handle(request, secret, async (p_event_id, p_event) => {
    const result = await fetch(
      new URL("/rest/v1/rpc/vault_stripe_event_v1", base),
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: {
          apikey: key,
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ p_store: store, p_event_id, p_event }),
      },
    );
    await result.body?.cancel();
    if (!result.ok) throw Error("Uncommitted event");
  });
});
