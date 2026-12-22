import type { CookieConsent, UtmParams } from '../types';

const UTM_STORAGE_KEY = 'watch_as_utm_pending';
const CONSENT_STORAGE_KEY = 'watch_as_cookie_consent';

const UTM_FIELDS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
] as const;

/**
 * Extracts UTM parameters from the current URL query string.
 * Does NOT persist anything unless the user has granted full cookie consent.
 */
export function extractUtmFromUrl(search: string = window.location.search): UtmParams | null {
  const params = new URLSearchParams(search);
  const found: Record<string, string | null> = {};
  let hasAny = false;

  for (const field of UTM_FIELDS) {
    const val = params.get(field)?.trim() || null;
    found[field] = val ? val.slice(0, 120) : null;
    if (val) hasAny = true;
  }

  if (!hasAny) return null;

  return {
    utm_source: found.utm_source,
    utm_medium: found.utm_medium,
    utm_campaign: found.utm_campaign,
    utm_term: found.utm_term,
    utm_content: found.utm_content,
    utm_captured_at: new Date().toISOString(),
  };
}

export function getStoredCookieConsent(): CookieConsent {
  try {
    const val = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (val === 'all' || val === 'essential') return val;
  } catch {
    // ignore storage errors
  }
  return 'unset';
}

export function setStoredCookieConsent(consent: CookieConsent): void {
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, consent);
    if (consent !== 'all') {
      sessionStorage.removeItem(UTM_STORAGE_KEY);
      localStorage.removeItem(UTM_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

// Held purely in memory when cookie consent has not yet been granted
let memoryPendingUtm: UtmParams | null = null;

/**
 * Keeps UTM attribution strictly gated behind cookie consent.
 * While consent is 'unset', holds URL UTM only in JS memory (no storage writes).
 * If consent is 'essential', clears any stored UTM immediately.
 * If consent is 'all', persists to localStorage so it survives OAuth redirects.
 */
export function captureUtmRespectingConsent(
  consent: CookieConsent,
  search?: string
): UtmParams | null {
  const fromUrl = extractUtmFromUrl(search);

  if (consent === 'essential') {
    memoryPendingUtm = null;
    clearStoredUtm();
    return null;
  }

  if (fromUrl) {
    if (consent === 'all') {
      try {
        localStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(fromUrl));
      } catch {
        // ignore
      }
      memoryPendingUtm = fromUrl;
    } else {
      memoryPendingUtm = fromUrl;
    }
    return fromUrl;
  }

  return consent === 'all' ? getStoredUtm(consent) : memoryPendingUtm;
}

export function getStoredUtm(consent: CookieConsent): UtmParams | null {
  if (consent !== 'all') return null;
  try {
    const raw = localStorage.getItem(UTM_STORAGE_KEY);
    if (!raw) return memoryPendingUtm;
    return JSON.parse(raw) as UtmParams;
  } catch {
    return memoryPendingUtm;
  }
}

export function promotePendingUtmIfConsented(consent: CookieConsent): UtmParams | null {
  if (consent !== 'all') {
    memoryPendingUtm = null;
    clearStoredUtm();
    return null;
  }
  const pending = getStoredUtm('all') || memoryPendingUtm;
  if (pending) {
    try {
      localStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(pending));
    } catch {
      // ignore
    }
  }
  return pending;
}

export function clearStoredUtm(): void {
  memoryPendingUtm = null;
  try {
    localStorage.removeItem(UTM_STORAGE_KEY);
    sessionStorage.removeItem(UTM_STORAGE_KEY);
  } catch {
    // ignore
  }
}
