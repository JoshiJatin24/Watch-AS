import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Plus, Search, X } from 'lucide-react';
import type { MediaType, TmdbMediaItem } from '../types';
import { getTmdbConfigMessage, isTmdbConfigured, searchTmdbMedia } from '../lib/tmdb';
import { formatReleaseYear } from '../lib/format';
import { usePlaylists } from '../context/PlaylistContext';
import { PosterArtwork } from './PosterArtwork';
import { CinemaLoader } from './CinemaLoader';

interface AddTitleModalProps {
  open: boolean;
  playlistId: string;
  playlistName: string;
  onClose: () => void;
}

export const AddTitleModal: React.FC<AddTitleModalProps> = ({
  open,
  playlistId,
  playlistName,
  onClose,
}) => {
  const { addItemToPlaylist, isMediaInPlaylist } = usePlaylists();

  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | MediaType>('all');
  const [results, setResults] = useState<TmdbMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setAddError(null);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setError(null);
      setLoading(false);
      return;
    }

    if (!isTmdbConfigured) {
      setError(getTmdbConfigMessage());
      setResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await searchTmdbMedia(trimmed, filterType, controller.signal);
        setResults(res.slice(0, 20));
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'TMDB search failed.');
        }
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, filterType, open]);

  const handleAdd = async (media: TmdbMediaItem) => {
    const key = `${media.media_type}-${media.id}`;
    setAddingKey(key);
    setAddError(null);
    const res = await addItemToPlaylist(playlistId, media);
    setAddingKey(null);
    if (res.error) {
      setAddError(res.error);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-title-heading"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/78"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 20, rotateX: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12, rotateX: -6 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="window-playlist-bg relative w-full max-w-2xl rounded-[30px] border-2 border-[#20e6d2]/65 overflow-hidden max-h-[86vh] flex flex-col"
            style={{
              boxShadow:
                '0 1px 0 rgba(255,255,255,0.14) inset, 0 32px 72px -14px rgba(0,0,0,0.88), 0 0 42px -10px var(--accent-aqua-glow)',
            }}
          >
            {/* Consistent subtle-blurred Playlist background */}
            <div className="playlist-bg-layer" aria-hidden="true">
              <div className="playlist-bg-layer-img" />
              <div className="playlist-bg-layer-scrim" />
            </div>
            {/* Header */}
            <div className="p-5 sm:p-6 border-b-2 border-[#354b46] bg-[#0d1413]/75 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-mono-num text-[11px] font-bold tracking-[0.18em] text-[#20e6d2]">
                    TMDB Search
                  </p>
                  <h2
                    id="add-title-heading"
                    className="mt-0.5 font-display font-black text-xl sm:text-2xl text-[#f6f2e8]"
                  >
                    Add To {playlistName}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close add title dialog"
                  className="btn-3d btn-3d-surface w-9 h-9 !p-0 shrink-0"
                >
                  <X size={17} />
                </button>
              </div>

              <div className="relative">
                <Search
                  size={18}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]"
                />
                <input
                  ref={inputRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Type A Movie Or TV Series Title..."
                  className="input-3d !pl-11"
                />
              </div>

              <div className="flex items-center gap-2">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'movie', label: 'Movies' },
                    { id: 'tv', label: 'TV Series' },
                  ] as const
                ).map((tab) => {
                  const active = filterType === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterType(tab.id)}
                      className={`btn-3d px-3.5 py-1.5 text-[11px] uppercase tracking-wider ${
                        active
                          ? tab.id === 'tv'
                            ? 'btn-3d-aqua'
                            : 'btn-3d-lime'
                          : 'btn-3d-surface'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Results (clean scrollbarless overflow) */}
            <div className="clean-scroll flex-1 overflow-y-auto p-5 sm:p-6">
              {addError && (
                <div
                  role="alert"
                  className="mb-3 rounded-2xl border-2 border-[#e63946] bg-[#e63946]/15 p-3.5 text-xs font-medium text-[var(--ink-primary)]"
                >
                  {addError}
                </div>
              )}

              {query.trim().length < 2 && (
                <div className="py-10 text-center space-y-2">
                  <p className="font-display font-bold text-base text-[var(--ink-primary)]">
                    Search Movies &amp; Series On TMDB
                  </p>
                  <p className="text-sm text-[var(--ink-secondary)]">
                    Enter At Least 2 Characters To Pull Posters, Years, And Official Titles
                    Automatically.
                  </p>
                </div>
              )}

              {loading && <CinemaLoader compact label="Fetching matches" />}

              {!loading && error && (
                <div className="rounded-2xl border-2 border-[var(--accent-tangerine)] bg-[var(--accent-tangerine-soft)] p-4 text-sm text-[var(--ink-primary)]">
                  {error}
                </div>
              )}

              {!loading && !error && query.trim().length >= 2 && results.length === 0 && (
                <div className="py-10 text-center text-sm text-[var(--ink-secondary)]">
                  No matches found on TMDB for &ldquo;{query.trim()}&rdquo;.
                </div>
              )}

              {!loading && !error && results.length > 0 && (
                <div className="space-y-2.5">
                  {results.map((media) => {
                    const key = `${media.media_type}-${media.id}`;
                    const alreadyIn = isMediaInPlaylist(playlistId, media.id, media.media_type);
                    const busy = addingKey === key;

                    return (
                      <div
                        key={key}
                        className="rounded-2xl border-2 p-3 flex items-center justify-between gap-3.5"
                        style={{
                          backgroundColor: 'rgba(13, 19, 18, 0.92)',
                          borderColor: alreadyIn
                            ? 'var(--accent-lime)'
                            : '#3d514b',
                          boxShadow: alreadyIn
                            ? '0 0 20px -6px var(--accent-lime-glow)'
                            : '0 4px 0 0 #070a09',
                        }}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="shrink-0 w-12 aspect-[2/3] rounded-xl overflow-hidden border border-[#0c0f0e]">
                            <PosterArtwork
                              posterPath={media.poster_path}
                              title={media.title}
                              mediaType={media.media_type}
                              size="w185"
                              className="w-full h-full"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="font-display font-bold text-sm text-[#f6f2e8] truncate">
                              {media.title}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-num text-[11px]">
                              <span
                                className="ink-sharp px-1.5 py-0.5 rounded border border-[#0c0f0e] text-[10px] font-bold"
                                style={{
                                  backgroundColor:
                                    media.media_type === 'tv'
                                      ? 'var(--accent-aqua)'
                                      : 'var(--accent-tangerine)',
                                  color: '#0c0f0e',
                                }}
                              >
                                {media.media_type === 'tv' ? 'Series' : 'Movie'}
                              </span>
                              <span className="text-[#b5c4be]">
                                {formatReleaseYear(media.release_date)}
                              </span>
                              {media.vote_average > 0 && (
                                <span className="text-[#ffd13b] font-bold">
                                  {media.vote_average.toFixed(1)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {alreadyIn ? (
                          <span
                            className="shrink-0 inline-flex items-center gap-1 font-mono-num text-[11px] font-bold uppercase px-3 py-1.5 rounded-xl border-2 border-[#0c0f0e]"
                            style={{ backgroundColor: 'var(--accent-lime)', color: '#0c0f0e' }}
                          >
                            <Check size={13} strokeWidth={3} />
                            In List
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAdd(media)}
                            className="shrink-0 btn-3d btn-3d-lime px-3.5 py-2 text-[11px] uppercase"
                          >
                            <Plus size={13} strokeWidth={3} />
                            {busy ? '...' : 'Add'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
