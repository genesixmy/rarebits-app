import { handle } from "./handler.ts";
const config = {
  sellerUrl: Deno.env.get("SUPABASE_URL") ?? "",
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  publicKey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  gateway: Deno.env.get("VAULT_BUYER_GATE") ?? "",
  storeId: Deno.env.get("VAULT_BUYER_STORE") ?? "",
  sessionConfig: Deno.env.get("VAULT_BUYER_SESSION_CONFIG") ?? "",
};
Deno.serve((req) => handle(req, config));
