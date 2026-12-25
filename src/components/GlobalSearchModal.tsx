import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Plus, Search, X } from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import { getAccentToken } from '../lib/accents';
import { formatReleaseYear, padRank } from '../lib/format';
import { getTmdbConfigMessage, isTmdbConfigured, searchTmdbMedia } from '../lib/tmdb';
import type { TmdbMediaItem } from '../types';
import { PosterArtwork } from './PosterArtwork';
import { CinemaLoader } from './CinemaLoader';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelectMediaToAdd: (media: TmdbMediaItem) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onClose,
  onSelectMediaToAdd,
}) => {
  const navigate = useNavigate();
  const { playlists } = usePlaylists();
  const [query, setQuery] = useState('');
  const [tmdbResults, setTmdbResults] = useState<TmdbMediaItem[]>([]);
  const [tmdbLoading, setTmdbLoading] = useState(false);
  const [tmdbError, setTmdbError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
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

  const normalized = query.trim().toLowerCase();

  const matchingPlaylists = useMemo(() => {
    if (!normalized) return playlists.slice(0, 4);
    return playlists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(normalized) ||
        pl.description.toLowerCase().includes(normalized)
    );
  }, [playlists, normalized]);

  const matchingPlaylistItems = useMemo(() => {
    if (!normalized) return [];
    const results: Array<{
      playlistId: string;
      playlistName: string;
      accentKey: string;
      itemId: string;
      title: string;
      mediaType: 'movie' | 'tv';
      posterPath: string | null;
      releaseDate: string | null;
      rank: number;
    }> = [];

    for (const pl of playlists) {
      for (const item of pl.items) {
        if (item.title.toLowerCase().includes(normalized)) {
          results.push({
            playlistId: pl.id,
            playlistName: pl.name,
            accentKey: pl.accent_key,
            itemId: item.id,
            title: item.title,
            mediaType: item.media_type,
            posterPath: item.poster_path,
            releaseDate: item.release_date,
            rank: item.rank,
          });
        }
      }
    }
    return results.slice(0, 8);
  }, [playlists, normalized]);

  // Debounced TMDB search
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setTmdbResults([]);
      setTmdbError(null);
      setTmdbLoading(false);
      return;
    }

    if (!isTmdbConfigured) {
      setTmdbResults([]);
      setTmdbError(getTmdbConfigMessage());
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setTmdbLoading(true);
      setTmdbError(null);
      try {
        const res = await searchTmdbMedia(trimmed, 'all', controller.signal);
        setTmdbResults(res.slice(0, 8));
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setTmdbError(err instanceof Error ? err.message : 'TMDB search failed.');
        }
      } finally {
        setTmdbLoading(false);
      }
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, open]);

  const jumpToPlaylist = (id: string) => {
    onClose();
    navigate(`/playlists/${id}`);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[110] flex items-start justify-center p-4 pt-12 sm:pt-20 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Global site search"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/80"
          />

          <motion.div
            initial={{ opacity: 0, y: -26, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative w-full max-w-3xl rounded-[28px] overflow-hidden border-2 border-[#20e6d2]/65 bg-[#0c1414] max-h-[84vh] flex flex-col"
            style={{
              boxShadow:
                '0 1px 0 rgba(255,255,255,0.14) inset, 0 32px 80px -10px rgba(0,0,0,0.95), 0 0 42px -12px rgba(32,230,210,0.48)',
            }}
          >
            {/* Luminous slim top accent bar */}
            <div
              aria-hidden="true"
              className="h-[3px] w-full"
              style={{
                background:
                  'linear-gradient(90deg, var(--accent-aqua) 0%, var(--accent-lime) 50%, var(--accent-gold) 100%)',
              }}
            />

            {/* Search input header */}
            <div className="p-4 sm:p-5 border-b-2 border-[#2a3d39] bg-[#0a1010] flex items-center gap-3">
              <div
                className="shrink-0 w-10 h-10 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center"
                style={{
                  backgroundColor: 'var(--accent-aqua)',
                  color: '#0c0f0e',
                  boxShadow:
                    '0 2px 0 0 var(--accent-aqua-rim), 0 0 14px -4px var(--accent-aqua-glow)',
                }}
              >
                <Search size={18} strokeWidth={2.8} />
              </div>
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search watchlists, saved titles, or TMDB movies & series..."
                className="w-full bg-transparent text-sm sm:text-base font-medium text-[#f6f2e8] placeholder:text-[#8ea39c] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search query"
                  className="btn-3d btn-3d-surface px-2.5 py-1.5 text-[10px] font-mono-num uppercase shrink-0"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close search"
                className="btn-3d btn-3d-surface w-9 h-9 !p-0 shrink-0"
              >
                <X size={17} />
              </button>
            </div>

            {/* Results area */}
            <div className="clean-scroll flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 bg-[#0d1515]">
              {/* 1. Playlists */}
              <section>
                <h3 className="font-mono-num text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--ink-muted)] mb-3">
                  Your Watchlists ({matchingPlaylists.length})
                </h3>
                {matchingPlaylists.length === 0 ? (
                  <p className="text-sm text-[var(--ink-secondary)]">
                    {normalized
                      ? 'No Watchlists Match This Search.'
                      : 'No Watchlists Yet. Head To Watchlists To Create Your First One.'}
                  </p>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {matchingPlaylists.map((pl) => {
                      const accent = getAccentToken(pl.accent_key);
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => jumpToPlaylist(pl.id)}
                          className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-3.5 flex items-center justify-between gap-3 text-left transition-transform duration-150 hover:-translate-y-0.5 hover:border-[var(--accent-lime)] cursor-pointer"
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
                              <p className="font-display font-bold text-sm text-[var(--ink-primary)] truncate">
                                {pl.name}
                              </p>
                              <p className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                                {pl.items.length} titles
                              </p>
                            </div>
                          </div>
                          <ArrowRight size={16} className="shrink-0 text-[var(--ink-muted)]" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 2. Saved Movies & Series inside Playlists */}
              {normalized && (
                <section>
                  <h3 className="font-mono-num text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--ink-muted)] mb-3">
                    In Your Watchlists ({matchingPlaylistItems.length})
                  </h3>
                  {matchingPlaylistItems.length === 0 ? (
                    <p className="text-sm text-[var(--ink-secondary)]">
                      No saved movies or series match &ldquo;{query.trim()}&rdquo;.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {matchingPlaylistItems.map((entry) => {
                        const accent = getAccentToken(entry.accentKey);
                        return (
                          <button
                            key={`${entry.playlistId}-${entry.itemId}`}
                            type="button"
                            onClick={() => jumpToPlaylist(entry.playlistId)}
                            className="w-full rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-2.5 flex items-center justify-between gap-3 text-left hover:border-[var(--accent-aqua)] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 aspect-[2/3] rounded-lg overflow-hidden border border-[#0c0f0e] shrink-0">
                                <PosterArtwork
                                  posterPath={entry.posterPath}
                                  title={entry.title}
                                  mediaType={entry.mediaType}
                                  size="w185"
                                  className="w-full h-full"
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="font-display font-bold text-sm text-[var(--ink-primary)] truncate">
                                  {entry.title}
                                </p>
                                <p className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                                  {entry.mediaType === 'movie' ? 'MOVIE' : 'SERIES'} /{' '}
                                  {formatReleaseYear(entry.releaseDate)} / Rank #
                                  {padRank(entry.rank)}
                                </p>
                              </div>
                            </div>
                            <span
                              className="shrink-0 font-mono-num text-[10px] font-bold uppercase px-2.5 py-1 rounded-lg border border-[#0c0f0e]"
                              style={{ backgroundColor: accent.solid, color: '#0c0f0e' }}
                            >
                              {entry.playlistName}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* 3. Live TMDB search */}
              {normalized.length >= 2 && (
                <section>
                  <h3 className="font-mono-num text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--accent-tangerine-text)] mb-3">
                    Add from TMDB
                  </h3>

                  {tmdbLoading && <CinemaLoader compact label="Searching TMDB" />}

                  {!tmdbLoading && tmdbError && (
                    <div className="rounded-2xl border-2 border-[var(--accent-tangerine)] bg-[var(--accent-tangerine-soft)] p-3.5 text-xs text-[var(--ink-primary)] leading-relaxed">
                      {tmdbError}
                    </div>
                  )}

                  {!tmdbLoading && !tmdbError && tmdbResults.length === 0 && (
                    <p className="text-sm text-[var(--ink-secondary)]">
                      No TMDB movies or series found for &ldquo;{query.trim()}&rdquo;.
                    </p>
                  )}

                  {!tmdbLoading && !tmdbError && tmdbResults.length > 0 && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {tmdbResults.map((media) => (
                        <div
                          key={`${media.media_type}-${media.id}`}
                          className="group rounded-2xl border-2 border-[#2f4540] bg-[#111c1b] p-3 flex items-center justify-between gap-3 transition-[border-color,transform] duration-150 hover:border-[#20e6d2] hover:-translate-y-0.5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-12 aspect-[2/3] rounded-lg overflow-hidden border border-[#0c0f0e] shrink-0 shadow-[0_6px_14px_rgba(0,0,0,0.5)]">
                              <PosterArtwork
                                posterPath={media.poster_path}
                                title={media.title}
                                mediaType={media.media_type}
                                size="w185"
                                className="w-full h-full group-hover:scale-105 transition-transform duration-200"
                              />
                            </div>
                            <div className="min-w-0 space-y-1">
                              <p className="font-display font-bold text-xs sm:text-sm text-[#f6f2e8] line-clamp-2 leading-snug">
                                {media.title}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[10px]">
                                <span
                                  className="ink-sharp font-bold px-1.5 py-0.5 rounded border border-[#0c0f0e]"
                                  style={{
                                    backgroundColor:
                                      media.media_type === 'tv'
                                        ? 'var(--accent-aqua)'
                                        : 'var(--accent-lime)',
                                    color: '#0c0f0e',
                                  }}
                                >
                                  {media.media_type === 'tv' ? 'SERIES' : 'MOVIE'}
                                </span>
                                <span className="text-[#c5d4cd]">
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
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onSelectMediaToAdd(media);
                            }}
                            className={`shrink-0 btn-3d px-3 py-1.5 text-[10px] uppercase ${
                              media.media_type === 'tv' ? 'btn-3d-aqua' : 'btn-3d-lime'
                            }`}
                          >
                            <Plus size={12} strokeWidth={3} />
                            Add
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
