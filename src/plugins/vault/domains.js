export function domainStatus(domain, now = Date.now()) {
  if (domain.state === 'quarantined') return 'Dikuarantin · Pemilikan tidak lagi disahkan';
  if (domain.state === 'pending') {
    if (domain.kind === 'platform') return 'Dalam persediaan';
    return Date.parse(domain.expires_at) <= now ? 'Kod telah luput' : 'Menunggu pengesahan TXT';
  }
  if (domain.state === 'verified') {
    return domain.target_ok ? 'Menunggu sijil SSL yang sah' : 'Menunggu sasaran DNS yang betul';
  }
  if (canUseDomain(domain, now)) return 'Aktif';
  return 'Menunggu semakan semula';
}

export function canUseDomain(domain, now = Date.now()) {
  return domain?.state === 'active' && Date.parse(domain.valid_until) > now;
}

export function inputError(value, suffix, reserve) {
  if (reserve) {
    if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(value) || value.startsWith('xn--')) {
      return 'Gunakan 3–40 huruf a–z atau angka. Sengkang hanya dibenarkan di tengah.';
    }
    return '';
  }
  if (value.length > 253 || !/\.[a-z]{2,63}$/.test(value) ||
      value.split('.').some(label => label.startsWith('xn--') || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    return 'Masukkan nama domain sahaja tanpa https://, port atau laluan.';
  }
  if (value === suffix || value.endsWith('.' + suffix)) return 'Gunakan domain sendiri di luar domain platform.';
  return '';
}

export function addressMessage(error) {
  const message = error?.message || '';
  if (message.includes('Stale address revision')) return 'Tetapan telah berubah. Semak senarai terkini sebelum mencuba lagi.';
  if (/Address unavailable|Invalid slug|Invalid custom domain/.test(message)) return 'Alamat tidak tersedia atau tidak sah. Cuba nama lain.';
  if (/Domain unavailable|Domain not active/.test(message)) return 'Status domain telah berubah. Semak senarai terkini.';
  return 'Perubahan tidak dapat disahkan. Semak senarai terkini sebelum mencuba lagi.';
}

export async function addresses(client, request = { action: 'list' }) {
  const { action, revision, value, id } = request;
  const args = { p_action: action };
  if (action !== 'list') {
    if (!Number.isSafeInteger(revision) || revision < 0) throw Error('Missing revision');
    args.p_revision = revision;
    if (['reserve', 'add'].includes(action) && value) args.p_value = value;
    else if (['primary','detach','renew'].includes(action) && id) args.p_domain = id;
    else throw Error('Invalid action');
  }
  const { data, error } = await client.rpc('vault_addresses_v1', args);
  if (error) throw error;
  if (!Array.isArray(data?.domains) || !Number.isSafeInteger(data.revision)) throw Error('Invalid directory');
  // Never put the one-time TXT value into query caches or persistent storage.
  const { configured, suffix, domains, primary_domain_id, slug } = data;
  return { directory: { configured, suffix, domains, primary_domain_id, slug, revision: data.revision },
    proof: data.challenge ? { id: data.domain_id, value: data.challenge } : null };
}
