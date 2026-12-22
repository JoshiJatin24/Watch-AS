import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { CookieConsent, UtmParams } from '../types';
import {
  captureUtmRespectingConsent,
  clearStoredUtm,
  getStoredCookieConsent,
  getStoredUtm,
  promotePendingUtmIfConsented,
  setStoredCookieConsent,
} from '../lib/utm';

export type ToastTone = 'lime' | 'tangerine' | 'aqua' | 'error';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface PreferencesContextValue {
  cookieConsent: CookieConsent;
  acceptAllCookies: () => void;
  acceptEssentialOnly: () => void;
  reopenCookieBanner: () => void;
  cookieBannerOpen: boolean;
  utmParams: UtmParams | null;
  lastUpdatedAt: string | null;
  recordLastUpdated: (iso?: string) => void;
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [cookieConsent, setCookieConsentState] = useState<CookieConsent>(() =>
    getStoredCookieConsent()
  );

  const [cookieBannerOpen, setCookieBannerOpen] = useState<boolean>(
    () => getStoredCookieConsent() === 'unset'
  );

  const [utmParams, setUtmParams] = useState<UtmParams | null>(() =>
    captureUtmRespectingConsent(getStoredCookieConsent())
  );

  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  // Ensure document root always stays on the default cinematic dark theme
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    try {
      localStorage.removeItem('watch_as_theme');
    } catch {
      // ignore
    }
  }, []);

  // Capture UTM on mount (strictly respecting cookie consent)
  useEffect(() => {
    const captured = captureUtmRespectingConsent(cookieConsent, window.location.search);
    if (captured) {
      setUtmParams(captured);
    }
  }, [cookieConsent]);

  const acceptAllCookies = useCallback(() => {
    setStoredCookieConsent('all');
    setCookieConsentState('all');
    setCookieBannerOpen(false);
    const promoted = promotePendingUtmIfConsented('all');
    setUtmParams(promoted || getStoredUtm('all'));
  }, []);

  const acceptEssentialOnly = useCallback(() => {
    setStoredCookieConsent('essential');
    setCookieConsentState('essential');
    setCookieBannerOpen(false);
    clearStoredUtm();
    setUtmParams(null);
  }, []);

  const reopenCookieBanner = useCallback(() => {
    setCookieBannerOpen(true);
  }, []);

  const recordLastUpdated = useCallback((iso?: string) => {
    const next = iso || new Date().toISOString();
    setLastUpdatedAt((prev) => {
      if (!prev) return next;
      return new Date(next).getTime() >= new Date(prev).getTime() ? next : prev;
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      const timerId = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3800);
      toastTimersRef.current.set(id, timerId);
    },
    []
  );

  const value = useMemo<PreferencesContextValue>(
    () => ({
      cookieConsent,
      acceptAllCookies,
      acceptEssentialOnly,
      reopenCookieBanner,
      cookieBannerOpen,
      utmParams,
      lastUpdatedAt,
      recordLastUpdated,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      cookieConsent,
      acceptAllCookies,
      acceptEssentialOnly,
      reopenCookieBanner,
      cookieBannerOpen,
      utmParams,
      lastUpdatedAt,
      recordLastUpdated,
      toasts,
      pushToast,
      dismissToast,
    ]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
};

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }
  return ctx;
}
