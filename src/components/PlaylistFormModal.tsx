import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, CheckCircle2, X } from 'lucide-react';
import type { AccentKey, PlaylistWithItems } from '../types';
import { ACCENT_KEYS, ACCENT_TOKENS } from '../lib/accents';

interface PlaylistFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialPlaylist?: PlaylistWithItems | null;
  defaultAccent?: AccentKey;
  onSubmit: (values: {
    name: string;
    description: string;
    accent_key: AccentKey;
    is_ranked: boolean;
  }) => Promise<{ error: string | null }>;
  onClose: () => void;
}

export const PlaylistFormModal: React.FC<PlaylistFormModalProps> = ({
  open,
  mode,
  initialPlaylist,
  defaultAccent = 'lime',
  onSubmit,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [accentKey, setAccentKey] = useState<AccentKey>(defaultAccent);
  const [isRanked, setIsRanked] = useState<boolean>(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const prevOpenRef = useRef(false);

  // Reset form strictly when transitioning closed -> open.
  // Never reset while open (e.g. when defaultAccent updates after creating a playlist).
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;

    setError(null);
    setSuccess(null);
    inFlightRef.current = false;
    if (mode === 'edit' && initialPlaylist) {
      setName(initialPlaylist.name);
      setDescription(initialPlaylist.description || '');
      setAccentKey(initialPlaylist.accent_key || 'lime');
      setIsRanked(typeof initialPlaylist.is_ranked === 'boolean' ? initialPlaylist.is_ranked : true);
    } else {
      setName('');
      setDescription('');
      setAccentKey(defaultAccent);
      setIsRanked(true);
    }
  }, [open, mode, initialPlaylist, defaultAccent]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current) return;

    setError(null);
    setSuccess(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 1) {
      setError('Watchlist Name Is Required.');
      return;
    }
    if (trimmedName.length > 80) {
      setError('Watchlist Name Must Be 80 Characters Or Fewer.');
      return;
    }

    inFlightRef.current = true;
    setSaving(true);
    try {
      const result = await onSubmit({
        name: trimmedName,
        description: description.trim(),
        accent_key: accentKey,
        is_ranked: isRanked,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      // Close automatically on successful creation/update (parent toast confirms)
      setSuccess(mode === 'create' ? 'Watchlist Created Successfully.' : 'Changes Saved Successfully.');
      onClose();
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  };

  const activeAccent = ACCENT_TOKENS[accentKey];

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="playlist-form-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !saving && onClose()}
            className="absolute inset-0 bg-black/78"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20, rotateX: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
            exit={{ opacity: 0, scale: 0.93, y: 12, rotateX: -6 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="window-playlist-bg relative w-full max-w-lg max-h-[92vh] overflow-hidden rounded-[28px] border-2"
            style={{
              borderColor: activeAccent.solid,
              boxShadow: `0 1px 0 rgba(255,255,255,0.14) inset, 0 32px 72px -14px rgba(0,0,0,0.88), 0 0 44px -10px ${activeAccent.glow}`,
            }}
          >
            {/* Consistent subtle-blurred Playlist background */}
            <div className="playlist-bg-layer" aria-hidden="true">
              <div className="playlist-bg-layer-img" />
              <div className="playlist-bg-layer-scrim" />
            </div>

            <div className="clean-scroll max-h-[90vh] overflow-y-auto p-5 sm:p-6">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Close Watchlist Modal"
              className="absolute top-5 right-5 btn-3d btn-3d-surface w-9 h-9 !p-0"
            >
              <X size={17} />
            </button>

            <div className="pr-10">
              <p
                className="font-mono-num text-[11px] font-bold tracking-[0.18em]"
                style={{ color: activeAccent.solid }}
              >
                {mode === 'create' ? 'New Sleeve' : 'Edit Sleeve'}
              </p>
              <h2
                id="playlist-form-title"
                className="mt-0.5 font-display font-black text-2xl tracking-[-0.03em] text-[#f6f2e8]"
              >
                {mode === 'create' ? 'Create Watchlist' : 'Update Watchlist'}
              </h2>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-xl border-2 border-[#e63946] bg-[#e63946]/15 px-3.5 py-2.5 text-xs text-[var(--ink-primary)] leading-relaxed"
              >
                {error}
              </div>
            )}

            {success && (
              <div
                role="status"
                className="mt-4 rounded-xl border-2 border-[var(--accent-lime)] bg-[var(--accent-lime-soft)] px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--ink-primary)]"
              >
                <CheckCircle2 size={16} style={{ color: 'var(--accent-lime)' }} />
                {success}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-3.5 space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="playlist-name-input"
                    className="font-mono-num text-[11px] font-bold tracking-[0.12em] text-[#d6e0da]"
                  >
                    Watchlist Name
                  </label>
                  <span className="font-mono-num text-[10px] text-[#9eb0a9]">
                    {name.length}/80
                  </span>
                </div>
                <input
                  id="playlist-name-input"
                  type="text"
                  maxLength={80}
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Example: Late Night Rainy Thrillers"
                  className="input-3d !py-2.5 !bg-[#0c1211]/92 !text-[#f6f2e8] !border-[#415751]"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="playlist-desc-input"
                    className="font-mono-num text-[11px] font-bold tracking-[0.12em] text-[#d6e0da]"
                  >
                    Description (Optional)
                  </label>
                  <span className="font-mono-num text-[10px] text-[#9eb0a9]">
                    {description.length}/400
                  </span>
                </div>
                <textarea
                  id="playlist-desc-input"
                  rows={2}
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Mood, Theme, Or Rules For This List..."
                  className="input-3d !py-2 !bg-[#0c1211]/92 !text-[#f6f2e8] !border-[#415751] resize-none"
                />
              </div>

              <div>
                <span className="block font-mono-num text-[11px] font-bold tracking-[0.12em] text-[#d6e0da] mb-1.5">
                  Watchlist Type
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    aria-pressed={isRanked}
                    onClick={() => setIsRanked(true)}
                    className={`rounded-2xl border-2 p-2.5 text-left transition-transform duration-150 cursor-pointer hover:-translate-y-0.5 ${
                      isRanked ? 'btn-3d-lime' : 'bg-[#0e1514]/90 text-[#f6f2e8] border-[#415751]'
                    }`}
                  >
                    <p className="font-display font-bold text-xs">Ranked Playlist</p>
                    <p className={`mt-0.5 text-[10px] ${isRanked ? 'text-[#0c0f0e]/80' : 'text-[#9eb0a9]'}`}>
                      Order &amp; Rank Numbers
                    </p>
                  </button>
                  <button
                    type="button"
                    aria-pressed={!isRanked}
                    onClick={() => setIsRanked(false)}
                    className={`rounded-2xl border-2 p-2.5 text-left transition-transform duration-150 cursor-pointer hover:-translate-y-0.5 ${
                      !isRanked ? 'btn-3d-aqua' : 'bg-[#0e1514]/90 text-[#f6f2e8] border-[#415751]'
                    }`}
                  >
                    <p className="font-display font-bold text-xs">Unranked Playlist</p>
                    <p className={`mt-0.5 text-[10px] ${!isRanked ? 'text-[#0c0f0e]/80' : 'text-[#9eb0a9]'}`}>
                      Clean List Without Ranks
                    </p>
                  </button>
                </div>
              </div>

              <div>
                <span className="block font-mono-num text-[11px] font-bold tracking-[0.12em] text-[#d6e0da] mb-1.5">
                  Sleeve Glow Accent
                </span>
                <div className="flex flex-wrap gap-2.5">
                  {ACCENT_KEYS.map((key) => {
                    const token = ACCENT_TOKENS[key];
                    const selected = accentKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setAccentKey(key)}
                        aria-label={token.label}
                        aria-pressed={selected}
                        title={token.label}
                        className="w-10 h-10 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center cursor-pointer transition-transform duration-150 hover:scale-110"
                        style={{
                          backgroundColor: token.solid,
                          boxShadow: selected
                            ? `0 0 0 3px var(--bg-elevated), 0 0 0 5px ${token.solid}, 0 0 18px ${token.glow}`
                            : '0 3px 0 0 #0c0f0e',
                        }}
                      >
                        {selected && <Check size={17} strokeWidth={3.2} color="#0c0f0e" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving}
                  className="btn-3d btn-3d-surface px-4 py-2.5 text-xs tracking-wider"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || Boolean(success)}
                  className="btn-3d btn-3d-lime px-6 py-2.5 text-xs tracking-wider"
                >
                  {saving
                    ? 'Saving...'
                    : mode === 'create'
                      ? 'Create Watchlist'
                      : 'Save Changes'}
                </button>
              </div>
            </form>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
