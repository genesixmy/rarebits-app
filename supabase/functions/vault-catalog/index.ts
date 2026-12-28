import { handle } from "./handler.ts";

// Keep gateway JWT verification enabled. Only this fixed RPC receives server credentials.
Deno.serve((request) =>
  handle(request, async (params) => {
    const base = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!base || !key) throw Error();
    const result = await fetch(new URL("/rest/v1/rpc/vault_read_v1", base), {
      method: "POST",
      redirect: "error",
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(6000),
    });
    if (!result.ok) {
      await result.body?.cancel();
      throw Error();
    }
    return result.json();
  })
);
