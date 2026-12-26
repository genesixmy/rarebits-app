// Storage layouts used by AddItemForm and ProfileSettings.
export function ownsBackupMedia(bucket, key, userId) {
  if (!userId || typeof key !== 'string' || !['item_images', 'avatars'].includes(bucket)) return false;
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
