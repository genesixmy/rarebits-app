import { handle } from "./handler.ts";

Deno.serve((request) =>
  handle(request, {
    base: Deno.env.get("SUPABASE_URL") ?? "",
    service: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    gate: Deno.env.get("VAULT_BUYER_GATE") ?? "",
    store: Deno.env.get("VAULT_BUYER_STORE") ?? "",
    webhookConfigured: /^whsec_[a-zA-Z0-9_-]{16,}$/.test(
      Deno.env.get("VAULT_STRIPE_TEST_WEBHOOK_SECRET") ?? "",
    ),
    testKey: Deno.env.get("VAULT_STRIPE_TEST_KEY") ?? "",
  })
);
