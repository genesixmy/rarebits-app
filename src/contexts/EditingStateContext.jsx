import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { editorKey, readEditor } from '@/lib/accountState';

const EditingStateContext = createContext();

export const EditingStateProvider = ({ children }) => {
  const { user } = useAuth();
  const userId = user?.id;
  const [editor, setEditor] = useState(() => readEditor(sessionStorage, userId));

  // Account changes unmount this provider. Do not reopen the old modal on return.
  useEffect(() => () => {
    if (!userId) return;
    try { sessionStorage.removeItem(editorKey(userId)); } catch { /* optional storage */ }
  }, [userId]);

  // Only retain an ID. The current account's inventory supplies the actual item.
  useEffect(() => {
    if (!userId) return;
    try {
      if (editor) sessionStorage.setItem(editorKey(userId), JSON.stringify(editor));
      else sessionStorage.removeItem(editorKey(userId));
    } catch {
      // Storage is optional when the browser disables persistence.
    }
  }, [editor, userId]);

  const openItem = useCallback(item => setEditor({ itemId: item?.id ?? null }), []);
  const clearEditingState = useCallback(() => setEditor(null), []);

  return (
    <EditingStateContext.Provider value={{ editor, openItem, clearEditingState }}>
      {children}
    </EditingStateContext.Provider>
  );
};

export const useEditingState = () => {
  const context = useContext(EditingStateContext);
  if (!context) throw new Error('useEditingState must be used within EditingStateProvider');
  return context;
};
