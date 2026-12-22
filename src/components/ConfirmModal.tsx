import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'lime';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => !loading && onCancel()}
            className="absolute inset-0 bg-black/75"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.93, y: 12 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="relative w-full max-w-md rounded-2xl p-6 panel-3d-elevated"
            style={{
              boxShadow:
                tone === 'danger'
                  ? '0 1px 0 rgba(255,255,255,0.1) inset, 0 28px 64px -16px rgba(0,0,0,0.85), 0 0 0 1.5px #e63946, 0 0 36px -8px rgba(230,57,70,0.45)'
                  : undefined,
            }}
          >
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              aria-label="Close confirmation dialog"
              className="absolute top-4 right-4 w-9 h-9 rounded-xl btn-3d btn-3d-surface !p-0"
            >
              <X size={17} />
            </button>

            <div className="flex items-start gap-3.5 pr-8">
              <div
                className="shrink-0 w-11 h-11 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center"
                style={{
                  backgroundColor:
                    tone === 'danger' ? '#e63946' : 'var(--accent-lime)',
                  color: tone === 'danger' ? '#ffffff' : '#0c0f0e',
                  boxShadow: '0 3px 0 0 #0c0f0e',
                }}
              >
                <AlertTriangle size={20} strokeWidth={2.5} />
              </div>
              <div>
                <h2
                  id="confirm-modal-title"
                  className="font-display font-bold text-lg leading-snug text-[var(--ink-primary)]"
                >
                  {title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
                  {description}
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={onCancel}
                disabled={loading}
                className="btn-3d btn-3d-surface px-4 py-2.5 text-xs uppercase tracking-wider"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={loading}
                className={`btn-3d px-5 py-2.5 text-xs uppercase tracking-wider ${
                  tone === 'danger' ? 'btn-3d-danger' : 'btn-3d-lime'
                }`}
              >
                {loading ? 'Working...' : confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
