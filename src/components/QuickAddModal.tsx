import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Plus, X } from 'lucide-react';
import type { TmdbMediaItem } from '../types';
import { usePlaylists } from '../context/PlaylistContext';
import { getAccentToken } from '../lib/accents';
import { formatReleaseYear } from '../lib/format';
import { PosterArtwork } from './PosterArtwork';

interface QuickAddModalProps {
  media: TmdbMediaItem | null;
  onClose: () => void;
}

export const QuickAddModal: React.FC<QuickAddModalProps> = ({ media, onClose }) => {
  const { playlists, addItemToPlaylist, createPlaylist, isMediaInPlaylist } = usePlaylists();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!media) return;
    setError(null);
    setNewName('');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [media, onClose]);

  const handleAdd = async (playlistId: string) => {
    if (!media) return;
    setBusyId(playlistId);
    setError(null);
    const result = await addItemToPlaylist(playlistId, media);
    setBusyId(null);
    if (result.error) {
      setError(result.error);
    }
  };

  const handleQuickCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!media) return;
    const clean = newName.trim();
    if (!clean) {
      setError('Enter A Name For Your New Watchlist.');
      return;
    }
    setCreating(true);
    setError(null);
    const created = await createPlaylist(clean, '');
    if (created.error || !created.data) {
      setCreating(false);
      setError(created.error || 'Could Not Create Watchlist.');
      return;
    }
    const added = await addItemToPlaylist(created.data.id, media);
    setCreating(false);
    if (added.error) {
      setError(added.error);
      return;
    }
    setNewName('');
  };

  return (
    <AnimatePresence>
      {media && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 sm:p-6 overflow-y-auto no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-add-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/80"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', stiffness: 380, damping: 28 }}
            className="relative z-10 my-auto w-full max-w-lg rounded-[28px] border-2 border-[#c8ff2e]/70 bg-[#0d1514] flex flex-col max-h-[calc(100vh-3rem)]"
            style={{
              boxShadow:
                '0 1px 0 rgba(255,255,255,0.16) inset, 0 8px 0 0 #070a09, 0 32px 80px -12px rgba(0,0,0,0.92), 0 0 46px -10px var(--accent-lime-glow)',
            }}
          >
            {/* Strictly clipped decorative background layer so content/buttons never clip */}
            <div className="playlist-bg-layer rounded-[26px] overflow-hidden" aria-hidden="true">
              <div className="playlist-bg-layer-img" />
              <div className="playlist-bg-layer-scrim" />
            </div>

            {/* Pinned Header (never clips on scroll or hover) */}
            <div className="relative z-10 shrink-0 px-6 pt-6 pb-4 flex items-start justify-between gap-4 border-b border-[#293d39]">
              <div className="flex items-center gap-4 min-w-0">
                <div className="shrink-0 w-14 aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#0c0f0e] shadow-[0_6px_14px_rgba(0,0,0,0.5)]">
                  <PosterArtwork
                    posterPath={media.poster_path}
                    title={media.title}
                    mediaType={media.media_type}
                    size="w185"
                    className="w-full h-full"
                  />
                </div>
                <div className="min-w-0">
                  <p className="font-mono-num text-[11px] font-bold tracking-[0.16em] text-[#c8ff2e]">
                    Add To Watchlist
                  </p>
                  <h2
                    id="quick-add-title"
                    className="mt-1 font-display font-black text-lg text-[#f6f2e8] leading-snug line-clamp-2"
                  >
                    {media.title}
                  </h2>
                  <p className="mt-0.5 font-mono-num text-xs text-[#c7d3cc]">
                    {media.media_type === 'movie' ? 'Movie' : 'Series'} /{' '}
                    {formatReleaseYear(media.release_date)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close Add To Watchlist Modal"
                className="shrink-0 w-9 h-9 rounded-xl btn-3d btn-3d-surface !p-0"
              >
                <X size={17} strokeWidth={2.6} />
              </button>
            </div>

            {/* Scrollable Playlist List (safe padding so hover lift never clips top border) */}
            <div className="relative z-10 px-6 py-4 flex-1 overflow-y-auto clean-scroll space-y-2.5 min-h-0">
              {error && (
                <div
                  role="alert"
                  className="mb-2 rounded-xl border-2 border-[#e63946] bg-[#e63946]/15 px-3.5 py-2.5 text-xs font-medium text-[var(--ink-primary)]"
                >
                  {error}
                </div>
              )}

              {playlists.length === 0 ? (
                <div className="rounded-2xl border-2 border-dashed border-[var(--border-strong)] p-5 text-center">
                  <p className="text-sm font-medium text-[var(--ink-secondary)]">
                    No Watchlists Yet. Create Your First One Below To Drop This Title In.
                  </p>
                </div>
              ) : (
                playlists.map((pl) => {
                  const accent = getAccentToken(pl.accent_key);
                  const alreadyIn = isMediaInPlaylist(pl.id, media.id, media.media_type);
                  const isBusy = busyId === pl.id;

                  return (
                    <button
                      key={pl.id}
                      type="button"
                      disabled={alreadyIn || isBusy}
                      onClick={() => void handleAdd(pl.id)}
                      className="w-full rounded-2xl border-2 p-3.5 flex items-center justify-between gap-3 text-left transition-[transform,border-color,box-shadow] duration-150 cursor-pointer disabled:cursor-default hover:scale-[1.01]"
                      style={{
                        backgroundColor: 'rgba(13, 19, 18, 0.92)',
                        borderColor: alreadyIn ? accent.solid : '#3d514b',
                        boxShadow: alreadyIn
                          ? `0 0 18px -6px ${accent.glow}`
                          : '0 3px 0 0 #070a09',
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="shrink-0 w-3.5 h-3.5 rounded-full border border-[#0c0f0e]"
                          style={{
                            backgroundColor: accent.solid,
                            boxShadow: `0 0 10px ${accent.glow}`,
                          }}
                        />
                        <div className="min-w-0">
                          <p className="font-display font-bold text-sm text-[#f6f2e8] truncate">
                            {pl.name}
                          </p>
                          <p className="font-mono-num text-[11px] text-[#9fb1aa]">
                            {pl.items.length} {pl.items.length === 1 ? 'Title' : 'Titles'}
                          </p>
                        </div>
                      </div>

                      {alreadyIn ? (
                        <span
                          className="ink-sharp shrink-0 inline-flex items-center gap-1 font-mono-num text-[11px] font-bold px-2.5 py-1 rounded-lg border border-[#0c0f0e]"
                          style={{ backgroundColor: accent.solid, color: '#0c0f0e' }}
                        >
                          <Check size={13} strokeWidth={3} />
                          Added
                        </span>
                      ) : (
                        <span className="shrink-0 inline-flex items-center gap-1 btn-3d btn-3d-surface px-3 py-1.5 text-[11px]">
                          <Plus size={13} strokeWidth={3} />
                          {isBusy ? '...' : 'Add'}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Pinned Quick-Create Footer */}
            <form
              onSubmit={(e) => void handleQuickCreateAndAdd(e)}
              className="relative z-10 shrink-0 px-6 pb-6 pt-4 border-t border-[#293d39]"
            >
              <label
                htmlFor="quick-playlist-name"
                className="block font-mono-num text-[11px] font-bold tracking-[0.14em] text-[#b9c8c2] mb-2"
              >
                Or Create A New Watchlist &amp; Add
              </label>
              <div className="flex gap-2.5">
                <input
                  id="quick-playlist-name"
                  type="text"
                  maxLength={80}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Example: Friday Sci-Fi Double Feature"
                  className="input-3d flex-1"
                />
                <button
                  type="submit"
                  disabled={creating}
                  className="btn-3d btn-3d-lime px-4 py-2.5 text-xs shrink-0"
                >
                  {creating ? '...' : 'Create'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
