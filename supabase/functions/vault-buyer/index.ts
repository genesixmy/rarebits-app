import { handle } from "./handler.ts";
const settings = {
  sellerUrl: Deno.env.get("SUPABASE_URL") ?? "",
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  buyerRef: Deno.env.get("VAULT_BUYER_TEST_AUTH_REF") ?? "",
  publicKey: Deno.env.get("VAULT_BUYER_TEST_PUBLIC_KEY") ?? "",
};
Deno.serve((request) => handle(request, settings));
