import React, { createContext, useContext, useState, useCallback } from 'react';
import { profileDraft, profileKey } from '@/lib/accountState';

const ProfileFormContext = createContext();
const emptyPasswords = { password: '', confirmPassword: '' };

export const ProfileFormProvider = ({ children, userId }) => {
  const [formData, setFormData] = useState(() => ({ ...profileDraft(), ...emptyPasswords }));

  const updateFormField = useCallback((field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (field !== 'username' && field !== 'avatarUrl') return;
    try {
      localStorage.setItem(profileKey(userId), JSON.stringify(profileDraft({ ...formData, [field]: value })));
    } catch {
      // Saving a draft is optional.
    }
  }, [formData, userId]);

  const resetToInitial = useCallback((profile, restoreDraft = false) => {
    let next = profileDraft(profile);
    try {
      const key = profileKey(userId);
      const saved = restoreDraft && localStorage.getItem(key);
      if (saved) {
        const draft = profileDraft(JSON.parse(saved));
        if (draft.username) next.username = draft.username;
      }
      if (!restoreDraft) localStorage.removeItem(key);
    } catch {
      // Keep the server profile if the draft cannot be read.
    }
    setFormData({ ...next, ...emptyPasswords });
  }, [userId]);

  return (
    <ProfileFormContext.Provider value={{ formData, updateFormField, resetToInitial }}>
      {children}
    </ProfileFormContext.Provider>
  );
};

export const useProfileForm = () => {
  const context = useContext(ProfileFormContext);
  if (!context) throw new Error('useProfileForm must be used within ProfileFormProvider');
  return context;
};
