// Storage layouts used by inventory, profile settings and private wallet receipts.
export function ownsBackupMedia(bucket, key, userId) {
  if (!userId || typeof key !== 'string' || !['item_images', 'avatars', 'wallet_receipts'].includes(bucket)) return false;
  if (/[\\%\u0000-\u001f]/.test(key) || key.split('/').some(part => !part || part === '.' || part === '..')) return false;
  return key.startsWith(userId + '/') ||
    (bucket === 'avatars' && !key.includes('/') && key.startsWith(userId + '-'));
}

export function validBackupMetadata(metadata) {
  const tables = metadata?.exported_tables;
  return typeof metadata?.checksum === 'string' && /^[a-f0-9]{64}$/i.test(metadata.checksum)
    && tables && typeof tables === 'object' && !Array.isArray(tables)
    && Object.keys(tables).length > 0
    && Object.values(tables).every(table =>
      Number.isSafeInteger(table?.row_count) && table.row_count >= 0
      && (table.source_table == null || typeof table.source_table === 'string'));
}

export function mediaCoverageIssue(metadata, files, transactions, warnings) {
  if (metadata.media_included === false) return 'Backup ini hanya mengandungi data.';
  if (metadata.media_count != null && metadata.media_count !== files.length) {
    return 'Jumlah fail media berbeza daripada metadata backup.';
  }
  if (!files.length && (metadata.media_included !== true || metadata.media_count !== 0
    || metadata.media_warnings?.length || warnings?.length)) {
    return 'Manifest kosong atau media gagal dieksport. Semak backup sebelum pemulihan.';
  }
  const receipts = new Set(files.filter(file => file.bucket === 'wallet_receipts').map(file => file.key));
  for (const tx of transactions) {
    if (!tx.receipt_path) continue;
    if (!receipts.has(tx.receipt_path) || !ownsBackupMedia('wallet_receipts', tx.receipt_path, tx.user_id)) {
      return 'Fail resit Wallet tiada atau tidak sepadan dengan transaksi. Eksport semula backup penuh.';
    }
  }
  return null;
}
