import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ExternalLink, Film, Plus, Tv, X } from 'lucide-react';
import type { TmdbMediaItem, TmdbTrailerItem } from '../types';
import { formatCalendarDate } from '../lib/dateTz';

interface TrailerPlayerModalProps {
  trailer: TmdbTrailerItem | null;
  onClose: () => void;
  onAddToPlaylist: (media: TmdbMediaItem) => void;
}

export const TrailerPlayerModal: React.FC<TrailerPlayerModalProps> = ({
  trailer,
  onClose,
  onAddToPlaylist,
}) => {
  useEffect(() => {
    if (!trailer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [trailer, onClose]);

  const handleAdd = () => {
    if (!trailer) return;
    onAddToPlaylist({
      id: trailer.tmdb_id,
      media_type: trailer.media_type,
      title: trailer.title,
      overview: trailer.overview,
      poster_path: trailer.poster_path,
      backdrop_path: trailer.backdrop_path,
      release_date: trailer.release_date,
      vote_average: trailer.vote_average,
      vote_count: trailer.vote_count,
      original_language: trailer.original_language,
      genre_ids: trailer.genre_ids,
    });
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {trailer && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[180] bg-black/88 no-print"
          style={{
            display: 'grid',
            placeItems: 'center',
            padding: '12px',
            overflow: 'hidden',
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="trailer-modal-title"
          onClick={onClose}
        >
          {/* NO CSS transform/scale on the iframe's ancestor — prevents YouTube corner-clip bug in Chrome/Safari */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-[20px] overflow-hidden border-2 border-[#ff5a26]/75 bg-[#0b1211] flex flex-col"
            style={{
              maxHeight: 'calc(100vh - 24px)',
              boxShadow:
                '0 10px 0 0 #060909, 0 28px 70px rgba(0,0,0,0.92), 0 0 38px -14px rgba(255,90,38,0.45)',
            }}
          >
            {/* Header */}
            <div className="shrink-0 p-3 sm:p-4 flex items-center justify-between gap-3 border-b-2 border-[#253733] bg-[#0e1615]">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[10px] font-bold">
                  <span
                    className="ink-sharp inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#0c0f0e]"
                    style={{
                      backgroundColor:
                        trailer.media_type === 'tv'
                          ? 'var(--accent-aqua)'
                          : 'var(--accent-tangerine)',
                      color: '#0c0f0e',
                    }}
                  >
                    {trailer.media_type === 'tv' ? <Tv size={10} /> : <Film size={10} />}
                    {trailer.media_type === 'tv' ? 'Web Series' : 'Movie'}
                  </span>
                  <span className="text-[#ffd13b]">Official Trailer</span>
                  {trailer.published_at && (
                    <span className="text-[#b9c8c2]">
                      · {formatCalendarDate(trailer.published_at)}
                    </span>
                  )}
                </div>
                <h2
                  id="trailer-modal-title"
                  className="font-display font-black text-sm sm:text-base text-[#f6f2e8] truncate"
                >
                  {trailer.title} — {trailer.video_name}
                </h2>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close Trailer Player"
                className="btn-3d btn-3d-surface shrink-0 w-9 h-9 !p-0"
              >
                <X size={17} strokeWidth={2.6} />
              </button>
            </div>

            {/* Classic intrinsic 16:9 box — fills edge-to-edge reliably on every browser */}
            <div
              style={{
                position: 'relative',
                width: '100%',
                height: 0,
                paddingBottom: '56.25%',
                backgroundColor: '#000',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              <iframe
                key={trailer.video_key}
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
                  trailer.video_key
                )}?autoplay=1&rel=0&modestbranding=1&playsinline=1`}
                title={`${trailer.title} ${trailer.video_name}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  border: 0,
                  display: 'block',
                }}
              />
            </div>

            {/* Footer Actions */}
            <div className="shrink-0 p-3 sm:p-3.5 flex items-center justify-between gap-2 bg-[#0e1615] border-t-2 border-[#253733]">
              <a
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(
                  trailer.video_key
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-3d btn-3d-surface flex-1 sm:flex-none justify-center h-9 px-3.5 text-[10.5px] tracking-wider whitespace-nowrap"
              >
                Watch On YouTube
                <ExternalLink size={12} />
              </a>

              <button
                type="button"
                onClick={handleAdd}
                className="btn-3d btn-3d-lime flex-1 sm:flex-none justify-center h-9 px-3.5 text-[10.5px] tracking-wider whitespace-nowrap"
              >
                <Plus size={13} strokeWidth={2.8} />
                Add To Watchlist
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
