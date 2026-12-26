// Persistent fields are explicitly selected. Passwords belong only in component state.
export const profileKey = id => 'rarebit_profile_form_draft_' + id;
export const editorKey = id => 'rarebit_editor:' + id;
export const backupKey = id => 'rarebits_full_backup_last_downloaded_at:' + id;

export function profileDraft(data) {
  return {
    username: typeof data?.username === 'string' ? data.username : '',
    avatarUrl: typeof data?.avatarUrl === 'string' ? data.avatarUrl : null,
  };
}

export function cleanLegacyState(local, session) {
  // Old session backups have no owner, so never attach them to the next login.
  for (const key of ['rarebit_profile_form_backup', 'rarebit_editing_item', 'rarebit_show_form', 'rarebit_form_data_backup']) {
    session.removeItem(key);
  }
  for (let i = local.length - 1; i >= 0; i--) {
    const key = local.key(i);
    if (!key?.startsWith(profileKey(''))) continue;
    try {
      const draft = JSON.parse(local.getItem(key));
      local.setItem(key, JSON.stringify(profileDraft(draft)));
    } catch {
      local.removeItem(key);
    }
  }
}

export function readEditor(storage, userId) {
  if (!userId) return null;
  try {
    const saved = JSON.parse(storage.getItem(editorKey(userId)));
    if (saved?.itemId === null || (typeof saved?.itemId === 'string' && saved.itemId)) {
      return { itemId: saved.itemId };
    }
  } catch {
    // Ignore unreadable state. The inventory list remains usable.
  }
  return null;
}
