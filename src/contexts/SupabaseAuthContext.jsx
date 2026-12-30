import React, { createContext, useContext, useState, useEffect } from 'react';
import { cleanLegacyState, editorKey, profileKey } from '@/lib/accountState';
import { supabase, authStorageKey } from '@/lib/customSupabaseClient';

import { useToast } from '@/components/ui/use-toast';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined);
  const [decision, setDecision] = useState(null);
  const [revision, setRevision] = useState(0);
  const token = session?.access_token;
  const checked = !!token && decision?.token === token;
  const user = checked && decision.status === 'approved' ? session.user : null;
  const loading = session === undefined || (!!token && !checked);
  const accessStatus = checked ? decision.status : null;
  const retryAccess = () => setRevision(n => n + 1);

  // Keep the auth callback synchronous. Bind each result to the exact JWT
  // that was checked, including when an older request finishes after logout.
  useEffect(() => {
    if (!token) {
      setDecision(null);
      return;
    }
    let active = true;
    let sequence = 0;
    const check = async () => {
      const current = ++sequence;
      let status = 'unavailable';
      try {
        const { data, error } = await supabase.rpc('seller_session_v1')
          .setHeader('Authorization', 'Bearer ' + token)
          .abortSignal(AbortSignal.timeout(15000));
        if (!error && typeof data === 'boolean') status = data ? 'approved' : 'denied';
      } catch { /* Never grant access on network or verification failure. */ }
      if (active && sequence === current) setDecision({ token, status });
    };
    const visible = () => { if (!document.hidden) check(); };
    check();
    document.addEventListener('visibilitychange', visible);
    const timer = setInterval(visible, 60000);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [token, revision]);

  async function acceptInvitation(code) {
    if (accessStatus !== 'denied' || !/^[a-f0-9]{64}$/.test(code)) return false;
    const { data, error } = await supabase.rpc('accept_seller_invite_v1', { p_token: code })
      .setHeader('Authorization', 'Bearer ' + token)
      .abortSignal(AbortSignal.timeout(15000));
    if (error || data !== true) return false;
    retryAccess();
    return true;
  }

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
      setSession(session?.user && session.access_token ? session : null);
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
    accessStatus, retryAccess, acceptInvitation,
    signIn: (data) => supabase.auth.signInWithPassword(data),
    signOut: async () => {
      // The SDK needs the stored access token to revoke the session.
      let result;
      try {
        result = await supabase.auth.signOut({ scope: 'local' });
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
      setSession(null);
      setDecision(null);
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