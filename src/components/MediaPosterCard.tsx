import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, Plus } from 'lucide-react';
import type { TmdbMediaItem } from '../types';
import { formatReleaseDate, GENRE_MAP } from '../lib/format';
import { PosterArtwork } from './PosterArtwork';

interface MediaPosterCardProps {
  item: TmdbMediaItem;
  index: number;
  variant: 'movie' | 'tv';
  actionMode?: 'playlist' | 'view_more';
  onAddToPlaylist: (item: TmdbMediaItem) => void;
  onOpenDetails?: (item: TmdbMediaItem) => void;
}

export const MediaPosterCard: React.FC<MediaPosterCardProps> = ({
  item,
  index,
  variant,
  actionMode = 'playlist',
  onAddToPlaylist,
  onOpenDetails,
}) => {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [hovered, setHovered] = useState(false);
  const buttonHoveredRef = useRef(false);
  const isTv = variant === 'tv';

  const accentSolid = isTv ? 'var(--accent-aqua)' : 'var(--accent-lime)';
  const accentGlow = isTv ? 'var(--accent-aqua-glow)' : 'var(--accent-lime-glow)';
  const secondarySolid = isTv ? 'var(--accent-gold)' : 'var(--accent-tangerine)';

  const primaryGenre = item.genre_ids?.[0] ? GENRE_MAP[item.genre_ids[0]] : null;
  const formattedIndex = index + 1 < 10 ? `0${index + 1}` : String(index + 1);

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    // Keep the card flat while interacting with the Playlist button so clicks never miss
    if (buttonHoveredRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 6,
      ry: (px - 0.5) * 8,
    });
  };

  const handleMouseEnter = () => {
    setHovered(true);
  };

  const handleMouseLeave = () => {
    setHovered(false);
    buttonHoveredRef.current = false;
    setTilt({ rx: 0, ry: 0 });
  };

  const handleButtonZoneEnter = () => {
    buttonHoveredRef.current = true;
    setTilt({ rx: 0, ry: 0 });
  };

  const handleButtonZoneLeave = () => {
    buttonHoveredRef.current = false;
  };

  return (
    <motion.article
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        scrollSnapAlign: 'start',
        transform: `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)${
          hovered ? ' translateY(-4px)' : ''
        }`,
        transition: 'transform 160ms ease-out',
      }}
      onClick={() => {
        if (onOpenDetails) onOpenDetails(item);
      }}
      className={`group relative shrink-0 w-[166px] sm:w-[218px] md:w-[238px] flex flex-col ${
        onOpenDetails ? 'cursor-pointer' : ''
      }`}
    >
      {/* Dimensional Poster Frame: border and glow sit directly on the rounded outer edge */}
      <div
        className={`relative w-full aspect-[2/3] overflow-hidden border-[2.5px] transition-[border-color,box-shadow] duration-200 ${
          isTv ? 'rounded-[22px]' : 'rounded-2xl'
        }`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: hovered ? accentSolid : 'var(--border-strong)',
          boxShadow: hovered
            ? `0 0 0 1px ${accentSolid}, 0 0 26px -2px ${accentGlow}, 0 20px 36px -12px rgba(0,0,0,0.76), 4px 5px 0 0 #0c0f0e`
            : `0 16px 32px -12px rgba(0,0,0,0.68), 4px 5px 0 0 #0c0f0e`,
        }}
      >
        {/* Artwork never intercepts pointer events */}
        <div className="pointer-events-none select-none w-full h-full">
          <PosterArtwork
            posterPath={item.poster_path}
            title={item.title}
            mediaType={item.media_type}
            size="w500"
            className="w-full h-full transition-transform duration-300 group-hover:scale-105"
          />
        </div>

        {/* Top floating stamps (non-blocking pointer events) */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 z-10 flex items-center justify-between gap-2">
          <span
            className="ink-sharp font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-lg border-2 border-[#0c0f0e]"
            style={{
              backgroundColor: accentSolid,
              color: '#0c0f0e',
              boxShadow: '0 2px 0 0 #0c0f0e',
            }}
          >
            {isTv ? `TV-${formattedIndex}` : `#${formattedIndex}`}
          </span>

          {item.vote_average > 0 && (
            <span
              className="ink-sharp font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-lg border-2 border-[#0c0f0e]"
              style={{
                backgroundColor: secondarySolid,
                color: '#0c0f0e',
                boxShadow: '0 2px 0 0 #0c0f0e',
              }}
              title={`${item.vote_count.toLocaleString()} Votes`}
            >
              {item.vote_average.toFixed(1)}
            </span>
          )}
        </div>

        {/* Clickable bottom action bar — flat & strictly above poster image */}
        <div
          onPointerEnter={handleButtonZoneEnter}
          onPointerLeave={handleButtonZoneLeave}
          className="absolute bottom-2.5 left-2.5 right-2.5 z-30 flex items-center gap-2 pointer-events-auto"
        >
          {actionMode === 'view_more' ? (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (onOpenDetails) onOpenDetails(item);
              }}
              className={`btn-3d flex-1 py-2 px-2.5 text-[10px] tracking-wider ${
                isTv ? 'btn-3d-aqua' : 'btn-3d-gold'
              }`}
              aria-label={`View More Details For ${item.title}`}
            >
              <Eye size={13} strokeWidth={2.8} />
              View More
            </button>
          ) : (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onAddToPlaylist(item);
              }}
              className={`btn-3d flex-1 py-2 px-2.5 text-[10px] tracking-wider ${
                isTv ? 'btn-3d-aqua' : 'btn-3d-lime'
              }`}
              aria-label={`Add ${item.title} To A Watchlist`}
            >
              <Plus size={13} strokeWidth={3} />
              Watchlist
            </button>
          )}
        </div>
      </div>

      {/* Editorial caption directly below artwork — high contrast over dark Movie/Series windows */}
      <div className="mt-3.5 px-1 space-y-1.5">
        <h3
          className="font-display font-black text-sm sm:text-[15px] leading-snug line-clamp-2 transition-colors duration-150"
          style={{
            color: hovered ? (isTv ? '#20e6d2' : '#c8ff2e') : '#f6f2e8',
            textShadow: hovered
              ? `0 2px 8px rgba(0,0,0,0.92), 0 0 14px ${accentGlow}`
              : '0 2px 7px rgba(0,0,0,0.9)',
          }}
        >
          {item.title}
        </h3>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-num text-[11px] text-[#c7d4ce]">
          <span
            className="font-bold"
            style={{ color: isTv ? '#20e6d2' : '#ffd13b' }}
          >
            {formatReleaseDate(item.release_date)}
          </span>
          {primaryGenre && (
            <>
              <span aria-hidden="true" className="text-[#6f837c]">/</span>
              <span className="text-[#e2e8e4]">{primaryGenre}</span>
            </>
          )}
          {item.original_language && (
            <>
              <span aria-hidden="true" className="text-[#6f837c]">/</span>
              <span className="uppercase">{item.original_language}</span>
            </>
          )}
        </div>
      </div>
    </motion.article>
  );
};
