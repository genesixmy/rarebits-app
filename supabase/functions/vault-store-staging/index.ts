import { handle } from "./handler.ts";

Deno.serve((request) => handle(request, {
  base: Deno.env.get("SUPABASE_URL") ?? "",
  service: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  anon: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  gate: Deno.env.get("VAULT_BUYER_GATE") ?? "",
  store: Deno.env.get("VAULT_BUYER_STORE") ?? "",
}));
