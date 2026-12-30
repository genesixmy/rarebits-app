// Email only until a separate verified phone provider is available.
export async function findClients(client, owner, term, signal) {
  const literal = term.trim().replace(/[\\%_]/g, '\\$&');
  if (!literal) return [];
  const request = client.from('clients').select('id,name,email')
    .eq('user_id', owner).ilike('name', '%' + literal + '%').order('name').limit(20);
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export async function invitation(client, id, action, email) {
  if (!['issue','status','revoke'].includes(action)) throw Error('Invalid action');
  const { data, error } = await client.rpc('vault_invite_v1', {
    p_client: id, p_action: action,
    ...(action === 'issue' && { p_channel: 'email', p_contact: email }),
  });
  if (error || !data) throw Error('Invitation unavailable');
  return data;
}

export function inviteUrl(store, result) {
  if (!store || store !== result.store || result.state !== 'pending' || !/^[a-f0-9]{64}$/.test(result.token)) {
    throw Error('Unexpected invitation');
  }
  return 'http://127.0.0.1:3101/invite#invite=' + result.token;
}
