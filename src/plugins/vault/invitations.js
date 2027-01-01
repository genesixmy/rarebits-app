// Match buyer_contact in migration 105. The RPC checks ownership and uniqueness.
export function invitationContacts(client) {
  const email = client.email?.trim();
  const contacts = email ? [{ channel: 'email', value: email }] : [];
  const phones = new Set();
  for (const row of client.client_phones || []) {
    let value = row.phone_number?.trim().replace(/[ ()-]/g, '');
    if (/^01\d{8,9}$/.test(value)) value = '+6' + value;
    if (/^601\d{8,9}$/.test(value)) value = '+' + value;
    if (/^\+[1-9]\d{7,14}$/.test(value)) phones.add(value);
  }
  for (const value of phones) contacts.push({ channel: 'phone', value });
  return contacts;
}

export async function findClients(client, owner, term, signal) {
  const literal = term.trim().replace(/[\\%_]/g, '\\$&');
  if (!literal) return [];
  const request = client.from('clients').select('id,name,email,client_phones(phone_number)')
    .eq('user_id', owner).ilike('name', '%' + literal + '%').order('name').limit(20);
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export async function invitation(client, id, action, contact, channel = 'email') {
  if (!['issue','status','revoke'].includes(action)) throw Error('Invalid action');
  if (action === 'issue' && (!['email','phone'].includes(channel) || !contact?.trim())) {
    throw Error('Invitation unavailable');
  }
  const { data, error } = await client.rpc('vault_invite_v1', {
    p_client: id, p_action: action,
    ...(action === 'issue' && { p_channel: channel, p_contact: contact }),
  });
  if (error || !data) throw Error('Invitation unavailable');
  return data;
}

// The staging invitation is loopback-only. Keep the token out of WhatsApp.
export function whatsappDraft(phone, expires, now = Date.now()) {
  if (!/^\+[1-9]\d{7,14}$/.test(phone) || !(Date.parse(expires) > now)) return null;
  const date = new Date(expires).toLocaleDateString('ms-MY', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur',
  });
  const message = [
    '[UJIAN] Jemputan Kedai Online',
    'Hai! Anda dijemput untuk mengaktifkan akaun pembeli supaya anda boleh menyemak pesanan anda.',
    '[Pautan jemputan sekali guna]',
    `Jemputan ini sah sehingga ${date}. Jangan kongsikan pautan ini dengan orang lain.`,
    'Pendaftaran adalah pilihan. Anda boleh abaikan mesej ini.',
  ].join('\n\n');
  return { message, href: 'https://wa.me/' + phone.slice(1) + '?text=' + encodeURIComponent(message) };
}

export function inviteUrl(store, result, labPort) {
  if (!store || store !== result.store || result.state !== 'pending' || !/^[a-f0-9]{64}$/.test(result.token)) {
    throw Error('Unexpected invitation');
  }
  if ('hostname' in result || 'revision' in result) {
    // Only an explicit offline test port can use a simulated domain.
    // Never send scoped tokens to the fixed staging shop.
    const { hostname, revision } = result;
    if (!Number.isInteger(labPort) || labPort < 1024 || labPort > 65535 ||
        !Number.isSafeInteger(revision) || revision < 1 ||
        typeof hostname !== 'string' || hostname.length > 253 || !hostname.endsWith('.test') ||
        !hostname.split('.').every(s => !s.startsWith('xn--') && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))) {
      throw Error('Domain invitation unavailable');
    }
    return 'http://' + hostname + ':' + labPort + '/invite#invite=' + result.token;
  }
  return 'http://127.0.0.1:3101/invite#invite=' + result.token;
}
