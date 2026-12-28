import { handle } from "./handler.ts";

// No caller-controlled host, credentials, RPC name or redirect.
const base = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
Deno.serve((request) =>
  handle(request, async (params) => {
    const rpc = params.p_image ? "vault_image_v1" : "vault_read_v1";
    if (!base || !key) throw Error();
    const result = await fetch(new URL("/rest/v1/rpc/" + rpc, base), {
      method: "POST",
      redirect: "error",
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        params.p_image
          ? {
            p_store: params.p_store,
            p_variant: params.p_variant,
            p_image: params.p_image,
          }
          : params,
      ),
      signal: AbortSignal.timeout(6000),
    });
    if (!result.ok) {
      await result.body?.cancel();
      throw Error();
    }
    return result.json();
  }, (path) => {
    if (!base || !key) throw Error();
    return fetch(
      new URL("/storage/v1/object/authenticated/item_images/" + path, base),
      {
        headers: { apikey: key, Authorization: "Bearer " + key },
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      },
    );
  })
);
