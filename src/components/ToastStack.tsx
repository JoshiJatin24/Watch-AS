import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import type { ToastTone } from '../context/PreferencesContext';

const TONE_STYLES: Record<ToastTone, { bg: string; ink: string; glow: string; tag: string }> = {
  lime: {
    bg: 'var(--accent-lime)',
    ink: '#0c0f0e',
    glow: 'var(--accent-lime-glow)',
    tag: 'DONE',
  },
  tangerine: {
    bg: 'var(--accent-tangerine)',
    ink: '#0c0f0e',
    glow: 'var(--accent-tangerine-glow)',
    tag: 'INFO',
  },
  aqua: {
    bg: 'var(--accent-aqua)',
    ink: '#0c0f0e',
    glow: 'var(--accent-aqua-glow)',
    tag: 'SYNC',
  },
  error: {
    bg: '#e63946',
    ink: '#ffffff',
    glow: 'rgba(230, 57, 70, 0.45)',
    tag: 'ERR',
  },
};

export const ToastStack: React.FC = () => {
  const { toasts, dismissToast } = usePreferences();

  return (
    <div
      className="fixed bottom-[88px] sm:bottom-5 left-4 sm:left-5 z-[140] flex flex-col gap-2.5 max-w-xs sm:max-w-sm w-[calc(100vw-2rem)] sm:w-[calc(100vw-2.5rem)] pointer-events-none floating-ui no-print"
      aria-live="polite"
      aria-atomic="false"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const style = TONE_STYLES[toast.tone];
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, x: -32, scale: 0.92 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -24, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              className="pointer-events-auto rounded-2xl border-2 border-[#0c0f0e] p-3.5 flex items-start gap-3"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                boxShadow: `0 4px 0 0 #0c0f0e, 0 12px 30px -8px ${style.glow}`,
              }}
            >
              <span
                className="shrink-0 font-mono-num text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-md border border-[#0c0f0e]"
                style={{ backgroundColor: style.bg, color: style.ink }}
              >
                {style.tag}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display font-bold text-xs text-[var(--ink-primary)] leading-snug">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="mt-0.5 text-xs text-[var(--ink-secondary)] leading-relaxed">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] p-0.5 cursor-pointer"
              >
                <X size={15} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
