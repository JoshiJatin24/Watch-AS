import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Cookie } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';

export const CookieBanner: React.FC = () => {
  const { cookieBannerOpen, acceptAllCookies, acceptEssentialOnly } = usePreferences();

  return (
    <AnimatePresence>
      {cookieBannerOpen && (
        <motion.aside
          initial={{ y: 90, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 90, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 360, damping: 28 }}
          aria-label="Cookie preferences"
          className="fixed bottom-[84px] sm:bottom-4 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-2xl z-[100] floating-ui no-print"
        >
          <div
            className="rounded-2xl border-2 border-[var(--border-strong)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              boxShadow:
                '0 1px 0 var(--bevel-top) inset, 0 22px 50px -12px rgba(0,0,0,0.75), 0 0 28px -10px var(--accent-aqua-glow)',
            }}
          >
            <div className="flex items-start gap-3 flex-1 min-w-0">
              <div
                className="shrink-0 w-9 h-9 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center"
                style={{ backgroundColor: 'var(--accent-aqua)', color: '#0c0f0e' }}
              >
                <Cookie size={18} strokeWidth={2.5} />
              </div>
              <p className="text-xs sm:text-sm leading-relaxed text-[var(--ink-secondary)]">
                We Use Essential Storage For Login And Preferences. Allow All Cookies To
                Preserve Campaign UTM Attribution Across Sessions.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={acceptEssentialOnly}
                className="btn-3d btn-3d-surface px-3.5 py-2 text-[11px] uppercase tracking-wider"
              >
                Essential Only
              </button>
              <button
                type="button"
                onClick={acceptAllCookies}
                className="btn-3d btn-3d-lime px-4 py-2 text-[11px] uppercase tracking-wider"
              >
                Accept All
              </button>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
};
