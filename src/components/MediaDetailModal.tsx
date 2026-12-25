import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar,
  Clock,
  Film,
  Globe,
  Info,
  Play,
  Plus,
  Sparkles,
  Star,
  Tv,
  Users,
  X,
} from 'lucide-react';
import type {
  TmdbDetailedMetadata,
  TmdbMediaItem,
  TmdbTrailerItem,
} from '../types';
import {
  fetchMediaDetailedMetadata,
  fetchTrailersAndTeasersForMedia,
  getBackdropUrl,
  isTmdbConfigured,
} from '../lib/tmdb';
import { formatReleaseDate, GENRE_MAP, toTitleCase } from '../lib/format';
import { formatDurationCompact } from '../lib/dateTz';
import { PosterArtwork } from './PosterArtwork';
import { CinemaLoader } from './CinemaLoader';
import { TrailerPlayerModal } from './TrailerPlayerModal';

interface MediaDetailModalProps {
  media: TmdbMediaItem | null;
  /** Only show Watch Trailer button when true (Upcoming Movies & Series). */
  showTrailerLinks?: boolean;
  onClose: () => void;
  onAddToPlaylist: (media: TmdbMediaItem) => void;
}

export const MediaDetailModal: React.FC<MediaDetailModalProps> = ({
  media,
  showTrailerLinks = false,
  onClose,
  onAddToPlaylist,
}) => {
  const [meta, setMeta] = useState<TmdbDetailedMetadata | null>(null);
  const [trailer, setTrailer] = useState<TmdbTrailerItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeVideo, setActiveVideo] = useState<TmdbTrailerItem | null>(null);

  useEffect(() => {
    if (!media) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeVideo) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [media, activeVideo, onClose]);

  useEffect(() => {
    if (!media || !isTmdbConfigured) {
      setMeta(null);
      setTrailer(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setMeta(null);
    setTrailer(null);
    setActiveVideo(null);

    const tasks: Array<Promise<unknown>> = [
      fetchMediaDetailedMetadata(media.id, media.media_type, controller.signal),
    ];
    if (showTrailerLinks) {
      tasks.push(fetchTrailersAndTeasersForMedia(media, controller.signal));
    }

    Promise.allSettled(tasks)
      .then((results) => {
        if (controller.signal.aborted) return;
        const metaRes = results[0];
        if (metaRes && metaRes.status === 'fulfilled') {
          setMeta(metaRes.value as TmdbDetailedMetadata);
        }
        if (showTrailerLinks && results[1] && results[1].status === 'fulfilled') {
          const v = results[1].value as { trailer: TmdbTrailerItem | null };
          setTrailer(v.trailer);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [media, showTrailerLinks]);

  const backdropUrl = getBackdropUrl(meta?.backdrop_path ?? media?.backdrop_path, 'w1280');
  const isTv = media?.media_type === 'tv';
  const accentHex = isTv ? 'var(--accent-aqua)' : 'var(--accent-gold)';
  const accentGlow = isTv ? 'rgba(32, 230, 210, 0.35)' : 'rgba(255, 209, 59, 0.35)';

  const genresList = media
    ? meta?.genres.length
      ? meta.genres.map((g) => g.name)
      : media.genre_ids.map((id) => GENRE_MAP[id]).filter(Boolean)
    : [];

  if (typeof document === 'undefined') return null;

  return (
    <>
      {createPortal(
        <AnimatePresence>
          {media && (
            <div
              className="fixed inset-0 z-[140] overflow-hidden no-print"
              role="dialog"
              aria-modal="true"
              aria-labelledby="media-detail-title"
            >
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={onClose}
                className="fixed inset-0 bg-black/84"
              />

              {/* Centered via stable absolute positioning — NEVER shifts when Trailer opens! */}
              <div className="pointer-events-none fixed inset-0 flex items-center justify-center p-3 sm:p-5">
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                  className="pointer-events-auto relative w-full max-w-3xl max-h-[84vh] rounded-[26px] overflow-hidden border-2 bg-[#0b1312] flex flex-col"
                  style={{
                    borderColor: isTv ? 'rgba(32, 230, 210, 0.65)' : 'rgba(255, 209, 59, 0.65)',
                    boxShadow: `0 1px 0 rgba(255,255,255,0.16) inset, 0 8px 0 0 #060909, 0 32px 84px rgba(0,0,0,0.92), 0 0 48px -14px ${accentGlow}`,
                  }}
                >
                  {/* Pinned Top Luminous Accent Strip */}
                  <div
                    aria-hidden="true"
                    className="h-1 w-full shrink-0"
                    style={{
                      background: isTv
                        ? 'linear-gradient(90deg, var(--accent-aqua) 0%, var(--accent-lime) 100%)'
                        : 'linear-gradient(90deg, var(--accent-gold) 0%, var(--accent-tangerine) 100%)',
                    }}
                  />

                  {/* Pinned Close Button */}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close Details"
                    className="btn-3d btn-3d-surface !absolute top-4 right-4 z-30 w-9 h-9 !p-0"
                  >
                    <X size={16} strokeWidth={2.7} />
                  </button>

                  {/* SINGLE Unified Scroll Container — Backdrop, Poster & Text scroll smoothly together */}
                  <div className="clean-scroll flex-1 overflow-y-auto min-h-0">
                    <div className="relative h-36 sm:h-40 overflow-hidden">
                      {backdropUrl ? (
                        <img
                          src={backdropUrl}
                          alt=""
                          className="w-full h-full object-cover object-center brightness-95"
                        />
                      ) : (
                        <div
                          className="w-full h-full"
                          style={{
                            backgroundImage:
                              'radial-gradient(circle at 20% 40%, rgba(255,209,59,0.28), transparent 55%), radial-gradient(circle at 80% 50%, rgba(32,230,210,0.28), transparent 55%), linear-gradient(135deg, #0b1414, #141e1d)',
                          }}
                        />
                      )}
                      <div
                        aria-hidden="true"
                        className="absolute inset-0"
                        style={{
                          background:
                            'linear-gradient(180deg, rgba(11,19,18,0.18) 0%, rgba(11,19,18,0.58) 52%, rgba(11,19,18,1) 100%)',
                        }}
                      />

                      <div className="absolute top-3.5 left-5 flex flex-wrap items-center gap-2 font-mono-num text-[10px] font-black pr-14">
                        <span
                          className="ink-sharp inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border-2 border-[#0c0f0e]"
                          style={{ backgroundColor: accentHex, color: '#0c0f0e' }}
                        >
                          {isTv ? <Tv size={11} strokeWidth={2.7} /> : <Film size={11} strokeWidth={2.7} />}
                          {isTv ? 'TV Series' : 'Movie'}
                        </span>
                        {media.original_language && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/20 bg-black/65 text-[#f6f2e8]">
                            <Globe size={10} className="text-[#20e6d2]" />
                            {media.original_language.toUpperCase()}
                          </span>
                        )}
                        {showTrailerLinks && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#ffd13b]/55 bg-[#1a1608]/85 text-[#ffd13b]">
                            <Sparkles size={10} />
                            Upcoming Release
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="px-5 sm:px-6 pb-6 -mt-14 relative z-10 space-y-5">
                      <div className="flex flex-col sm:flex-row gap-4 sm:gap-5 items-start">
                        <div
                          className="shrink-0 w-24 sm:w-32 aspect-[2/3] rounded-2xl overflow-hidden border-[2.5px] border-[#0c0f0e]"
                          style={{
                            boxShadow: `0 14px 30px rgba(0,0,0,0.9), 0 0 24px -8px ${accentHex}`,
                          }}
                        >
                          <PosterArtwork
                            posterPath={meta?.poster_path ?? media.poster_path}
                            title={media.title}
                            mediaType={media.media_type}
                            size="w342"
                            className="w-full h-full"
                          />
                        </div>

                        <div className="flex-1 min-w-0 sm:pt-14 space-y-3">
                          <h2
                            id="media-detail-title"
                            className="font-display font-black text-2xl sm:text-[1.9rem] text-[#fffaf0] leading-[1.12] tracking-[-0.025em]"
                            style={{
                              textShadow: `0 3px 14px rgba(0,0,0,0.95), 0 0 22px ${accentGlow}`,
                            }}
                          >
                            {toTitleCase(meta?.title || media.title)}
                          </h2>

                          <div className="flex flex-wrap items-center gap-2 font-mono-num text-[11px]">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#ffd13b]/45 bg-[#141208] text-[#ffd13b] font-bold">
                              <Calendar size={12} />
                              {toTitleCase(formatReleaseDate(media.release_date))}
                            </span>

                            {(meta?.vote_average ?? media.vote_average) > 0 && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#c8ff2e]/45 bg-[#101809] text-[#c8ff2e] font-bold">
                                <Star size={12} fill="currentColor" />
                                {(meta?.vote_average ?? media.vote_average).toFixed(1)}
                              </span>
                            )}

                            {meta?.runtime ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#20e6d2]/45 bg-[#0a1817] text-[#e4f3ef] font-bold">
                                <Clock size={12} className="text-[#20e6d2]" />
                                {toTitleCase(formatDurationCompact(meta.runtime))}
                              </span>
                            ) : meta?.number_of_seasons ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#20e6d2]/45 bg-[#0a1817] text-[#e4f3ef] font-bold">
                                <Tv size={12} className="text-[#20e6d2]" />
                                {meta.number_of_seasons}{' '}
                                {meta.number_of_seasons === 1 ? 'Season' : 'Seasons'}
                              </span>
                            ) : null}
                          </div>

                          {genresList.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {genresList.slice(0, 6).map((g) => (
                                <span
                                  key={g}
                                  className="font-mono-num text-[10px] font-bold px-2.5 py-0.5 rounded-md border border-[#3a544e] bg-[#12201e] text-[#eaf4ef]"
                                >
                                  {toTitleCase(g)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {loading && !meta ? (
                        <div className="py-5">
                          <CinemaLoader compact label="Loading Release Info" />
                        </div>
                      ) : (
                        <>
                          <div
                            className="relative rounded-2xl border-2 border-[#2d4540] bg-[#0e1817] p-4 sm:p-5 space-y-2 overflow-hidden"
                            style={{
                              boxShadow:
                                '0 1px 0 rgba(255,255,255,0.08) inset, 0 5px 0 0 #070b0a',
                            }}
                          >
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-0 bottom-0 w-1.5"
                              style={{
                                backgroundColor: accentHex,
                                boxShadow: `0 0 14px ${accentHex}`,
                              }}
                            />
                            <p className="font-mono-num text-[10.5px] font-black tracking-[0.16em] text-[#20e6d2] pl-2">
                              Storyline Overview
                            </p>
                            <p className="text-[14px] text-[#f0f6f2] leading-[1.7] font-medium tracking-[0.01em] pl-2">
                              {toTitleCase(
                                meta?.overview ||
                                  media.overview ||
                                  'No Synopsis Has Been Published On TMDB For This Title Yet.'
                              )}
                            </p>
                          </div>

                          {meta && (meta.directors.length > 0 || meta.cast.length > 0) && (
                            <div className="grid sm:grid-cols-2 gap-3.5">
                              {meta.directors.length > 0 && (
                                <div className="rounded-2xl border-2 border-[#2d4540] bg-[#0d1716] px-4 py-3 space-y-1">
                                  <p className="font-mono-num text-[10.5px] font-black tracking-[0.12em] text-[#ffd13b]">
                                    {isTv ? 'Creators' : 'Directors'}
                                  </p>
                                  <p className="text-[13px] font-semibold text-[#f5faf7] leading-relaxed">
                                    {meta.directors.map((d) => toTitleCase(d.name)).join(' · ')}
                                  </p>
                                </div>
                              )}
                              {meta.cast.length > 0 && (
                                <div className="rounded-2xl border-2 border-[#2d4540] bg-[#0d1716] px-4 py-3 space-y-1">
                                  <p className="font-mono-num text-[10.5px] font-black tracking-[0.12em] text-[#20e6d2] inline-flex items-center gap-1.5">
                                    <Users size={12} />
                                    Featured Cast
                                  </p>
                                  <p className="text-[13px] font-semibold text-[#f5faf7] leading-relaxed">
                                    {meta.cast
                                      .slice(0, 6)
                                      .map((c) => toTitleCase(c.name))
                                      .join(' · ')}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Pinned Bottom Action Dock (Trailer hidden on mobile; desktop only) */}
                  <div className="shrink-0 px-4 sm:px-6 py-3.5 border-t-2 border-[#253834] bg-[#09100f] flex flex-wrap items-center justify-center sm:justify-between gap-2.5">
                    {showTrailerLinks && trailer ? (
                      <button
                        type="button"
                        onClick={() => setActiveVideo(trailer)}
                        className="btn-3d btn-3d-tangerine hidden sm:inline-flex justify-center h-10 px-5 text-[11px] tracking-wider whitespace-nowrap"
                      >
                        <Play size={13} fill="currentColor" />
                        Watch Trailer
                      </button>
                    ) : showTrailerLinks && !loading && !trailer ? (
                      <span className="hidden sm:inline-flex items-center justify-center gap-1.5 font-mono-num text-[10px] font-bold px-3 py-2 rounded-lg border border-[#2d423e] bg-[#0e1716] text-[#b4c4bd]">
                        <Info size={12} />
                        No Official Trailer Available Yet
                      </span>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => onAddToPlaylist(media)}
                      className="btn-3d btn-3d-lime w-full sm:w-auto sm:ml-auto justify-center h-10 px-5 text-[11px] tracking-wider whitespace-nowrap"
                    >
                      <Plus size={14} strokeWidth={2.8} />
                      Add To Watchlist
                    </button>
                  </div>
                </motion.div>
              </div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Portaled Embedded Official Trailer Player (Completely Decoupled From Background Window) */}
      {showTrailerLinks && (
        <TrailerPlayerModal
          trailer={activeVideo}
          onClose={() => setActiveVideo(null)}
          onAddToPlaylist={(m) => {
            setActiveVideo(null);
            onAddToPlaylist(m);
          }}
        />
      )}
    </>
  );
};
