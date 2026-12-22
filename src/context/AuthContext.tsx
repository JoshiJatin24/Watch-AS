import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, getSupabaseConfigMessage, supabase } from '../lib/supabase';
import { usePreferences } from './PreferencesContext';
import { getStoredUtm } from '../lib/utm';

interface AuthResult {
  error: string | null;
  message?: string;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  configured: boolean;
  signInWithEmail: (email: string, password: string) => Promise<AuthResult>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const { cookieConsent, utmParams } = usePreferences();
  const syncedUserRef = useRef<string | null>(null);

  // Persist user preferences (theme, cookie consent, and consent-gated UTM) to Supabase
  const syncPreferencesToServer = useCallback(
    async (activeUser: User) => {
      if (!supabase) return;
      try {
        const consentedUtm =
          cookieConsent === 'all' ? getStoredUtm('all') || utmParams : null;

        const payload: Record<string, unknown> = {
          user_id: activeUser.id,
          theme: 'dark',
          cookie_consent: cookieConsent,
        };

        if (cookieConsent === 'all' && consentedUtm) {
          payload.utm_source = consentedUtm.utm_source;
          payload.utm_medium = consentedUtm.utm_medium;
          payload.utm_campaign = consentedUtm.utm_campaign;
          payload.utm_term = consentedUtm.utm_term;
          payload.utm_content = consentedUtm.utm_content;
          payload.utm_captured_at = consentedUtm.utm_captured_at;
        } else if (cookieConsent === 'essential') {
          payload.utm_source = null;
          payload.utm_medium = null;
          payload.utm_campaign = null;
          payload.utm_term = null;
          payload.utm_content = null;
          payload.utm_captured_at = null;
        }

        await supabase.from('user_preferences').upsert(payload, { onConflict: 'user_id' });
      } catch {
        // Non-blocking sync; avoid breaking auth flow if preferences table is missing
      }
    },
    [cookieConsent, utmParams]
  );

  // Load initial session and subscribe to auth changes
  useEffect(() => {
    if (!supabase || !isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let active = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session);
        setUser(data.session?.user ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // On user login, sync cookie consent & UTM preferences
  useEffect(() => {
    if (!supabase || !user || syncedUserRef.current === user.id) return;
    syncedUserRef.current = user.id;

    void syncPreferencesToServer(user);
  }, [user, syncPreferencesToServer]);

  // Keep user_preferences updated whenever cookie consent changes while logged in
  useEffect(() => {
    if (!user || !supabase || syncedUserRef.current !== user.id) return;
    const timer = window.setTimeout(() => {
      void syncPreferencesToServer(user);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [cookieConsent, user, syncPreferencesToServer]);

  const signInWithEmail = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase || !isSupabaseConfigured) {
      return { error: getSupabaseConfigMessage() };
    }
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) return { error: error.message };
      return { error: null, message: 'Signed In Successfully.' };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Unable To Sign In Right Now.' };
    }
  }, []);

  const signUpWithEmail = useCallback(
    async (name: string, email: string, password: string): Promise<AuthResult> => {
      if (!supabase || !isSupabaseConfigured) {
        return { error: getSupabaseConfigMessage() };
      }
      try {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
            data: {
              full_name: name.trim(),
              display_name: name.trim(),
            },
          },
        });
        if (error) return { error: error.message };

        if (!data.session) {
          return {
            error: null,
            message:
              'Account Created. Check Your Inbox To Verify Your Email Address Before Signing In.',
          };
        }
        return { error: null, message: 'Account Created. Taking You To WATCH AS.' };
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : 'Unable To Create Account Right Now.',
        };
      }
    },
    []
  );

  const signOut = useCallback(async (): Promise<AuthResult> => {
    if (!supabase) {
      setSession(null);
      setUser(null);
      return { error: null };
    }
    try {
      const { error } = await supabase.auth.signOut();
      if (error) return { error: error.message };
      syncedUserRef.current = null;
      return { error: null, message: 'Signed out.' };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Unable to sign out.' };
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      loading,
      configured: isSupabaseConfigured,
      signInWithEmail,
      signUpWithEmail,
      signOut,
    }),
    [user, session, loading, signInWithEmail, signUpWithEmail, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
