// Pass only the client bound to the caller's Authorization header.
// A missing RPC, unavailable database or malformed reply never grants access.
export async function sellerAccess(client) {
  try {
    const { data, error } = await client.rpc('seller_session_v1');
    return !error && typeof data === 'boolean' ? data : null;
  } catch {
    return null;
  }
}
