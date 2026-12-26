import React, { createContext, useContext, useState, useEffect } from 'react';
import { cleanLegacyState, editorKey, profileKey } from '@/lib/accountState';
import { supabase, authStorageKey } from '@/lib/customSupabaseClient';

import { useToast } from '@/components/ui/use-toast';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const { toast } = useToast();

  useEffect(() => {
    try {
      cleanLegacyState(localStorage, sessionStorage);
    } catch {
      // Private browsing may disable storage.
    }

    let active = true;
    let receivedEvent = false;
    const applySession = session => {
      if (!active) return;
      setUser(session?.user ?? null);
      setLoading(false);
    };
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      receivedEvent = true;
      applySession(session);
    });

    // An older initial read must never overwrite a newer sign-in or sign-out.
    supabase.auth.getSession().then(({ data }) => {
      if (!receivedEvent) applySession(data?.session);
    }).catch(() => {
      if (!receivedEvent) applySession(null);
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const value = {
    signUp: (data) => supabase.auth.signUp(data),
    signIn: (data) => supabase.auth.signInWithPassword(data),
    signOut: async () => {
      // The SDK needs the stored access token to revoke the session.
      let result;
      try {
        result = await supabase.auth.signOut();
      } catch (error) {
        result = { error };
      }

      // Preserve local sign-out even if the server is unavailable.
      try {
        if (user?.id) {
          sessionStorage.removeItem(editorKey(user.id));
          localStorage.removeItem(profileKey(user.id));
        }
        // If the SDK could not revoke the session, still forget this project's token.
        if (result.error) localStorage.removeItem(authStorageKey);
      } catch {
        // In-memory state must still be reset if storage is unavailable.
      }
      setUser(null);
      if (result.error) {
        toast({
          title: 'Log keluar pada pelayan gagal',
          description: 'Sesi pada pelayar ini telah ditutup. Sesi pada peranti lain mungkin masih aktif.',
          variant: 'destructive',
        });
      }
      return result;
    },
    user,
    loading,
  };

  return <AuthContext.Provider key={user?.id ?? 'guest'} value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}