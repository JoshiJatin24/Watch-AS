import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Copy, Edit3, Trash2 } from 'lucide-react';
import type { PlaylistWithItems } from '../types';
import { getAccentToken } from '../lib/accents';
import { formatShortDate, padRank } from '../lib/format';
import { PosterArtwork } from './PosterArtwork';

interface PlaylistCollageCardProps {
  playlist: PlaylistWithItems;
  index: number;
  onCopy: (playlist: PlaylistWithItems) => void;
  onEdit: (playlist: PlaylistWithItems) => void;
  onDelete: (playlist: PlaylistWithItems) => void;
}

export const PlaylistCollageCard: React.FC<PlaylistCollageCardProps> = ({
  playlist,
  index,
  onCopy,
  onEdit,
  onDelete,
}) => {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const accent = getAccentToken(playlist.accent_key);
  const topFour = [...playlist.items].sort((a, b) => a.rank - b.rank).slice(0, 4);

  const movieCount = playlist.items.filter((i) => i.media_type === 'movie').length;
  const tvCount = playlist.items.filter((i) => i.media_type === 'tv').length;

  const handleMove = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({ rx: (0.5 - py) * 6, ry: (px - 0.5) * 7 });
  };

  const fanTransforms = [
    'rotate(-8deg) translate(-24px, 4px)',
    'rotate(-2.5deg) translate(-7px, -2px)',
    'rotate(3.5deg) translate(12px, 1px)',
    'rotate(8.5deg) translate(28px, 6px)',
  ];

  return (
    <article
      onMouseMove={handleMove}
      onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
      style={{
        transform: `perspective(1000px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        transition: 'transform 180ms ease-out, border-color 200ms ease, box-shadow 220ms ease',
        borderColor: accent.solid,
        boxShadow: `0 1px 0 rgba(255,255,255,0.12) inset, 0 24px 48px -18px rgba(0,0,0,0.82), 0 6px 0 0 #090c0b, 0 0 28px -14px ${accent.glow}`,
      }}
      className="surface-cinematic group relative rounded-[28px] border-2 overflow-hidden flex flex-col hover:shadow-[0_32px_60px_-16px_rgba(0,0,0,0.88)]"
    >
      {/* Balanced, slim centered neon accent bar on top rim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 z-30 h-[3px] w-24 sm:w-28 rounded-b-full transition-all duration-200 group-hover:w-36"
        style={{
          backgroundColor: accent.solid,
          boxShadow: `0 0 12px ${accent.glow}, 0 2px 6px rgba(0,0,0,0.6)`,
        }}
      />
      {/* Glowing colored ambient stage with consistent subtle-blurred Playlist background */}
      <Link
        to={`/playlists/${playlist.id}`}
        className="relative isolate h-36 sm:h-40 overflow-hidden flex items-center justify-center border-b-2 border-[#354a45] focus-visible:outline-offset-[-4px]"
      >
        <div className="playlist-bg-layer" aria-hidden="true">
          <div className="playlist-window-bg-img" />
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(240px circle at 50% 60%, ${accent.glowSoft}, transparent 72%), linear-gradient(180deg, rgba(12,17,17,0.48), rgba(14,20,20,0.64))`,
            }}
          />
        </div>
        {/* Oversized background index numeral */}
        <span
          aria-hidden="true"
          className="pointer-events-none select-none absolute -top-3 left-3.5 font-display font-black text-[4rem] leading-none tracking-[-0.06em]"
          style={{ color: accent.solid, opacity: 0.16 }}
        >
          {padRank(index + 1)}
        </span>

        {/* Top right count pill */}
        <span
          className="absolute top-2.5 right-2.5 z-20 font-mono-num text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-lg border-2 border-[#0c0f0e]"
          style={{
            backgroundColor: accent.solid,
            color: accent.ink,
            boxShadow: `0 2px 0 0 #0c0f0e, 0 0 16px -4px ${accent.glow}`,
          }}
        >
          {playlist.items.length} {playlist.items.length === 1 ? 'TITLE' : 'TITLES'}
        </span>

        {/* Fanned 3D poster deck OR creative empty sleeve */}
        {topFour.length > 0 ? (
          <div className="relative w-full h-full flex items-center justify-center pt-3">
            {topFour.map((item, i) => {
              const offsetStyle =
                topFour.length === 1
                  ? 'rotate(-2deg) translateY(0px)'
                  : fanTransforms[i] || 'none';
              return (
                <div
                  key={item.id}
                  className="absolute w-[74px] sm:w-[82px] aspect-[2/3] rounded-lg overflow-hidden border-2 border-[#0c0f0e] transition-transform duration-300 group-hover:-translate-y-2 group-hover:scale-105"
                  style={{
                    transform: offsetStyle,
                    zIndex: 10 + i,
                    boxShadow: `0 10px 22px rgba(0,0,0,0.65), 0 0 16px -8px ${accent.glow}`,
                  }}
                >
                  <PosterArtwork
                    posterPath={item.poster_path}
                    title={item.title}
                    mediaType={item.media_type}
                    size="w342"
                    className="w-full h-full"
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="relative flex flex-col items-center justify-center gap-1.5">
            <div
              className="w-16 h-22 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-0.5 -rotate-6 transition-transform duration-300 group-hover:rotate-0"
              style={{
                borderColor: accent.solid,
                backgroundColor: 'var(--bg-surface)',
                boxShadow: `0 0 22px -8px ${accent.glow}`,
              }}
            >
              <span
                className="font-mono-num text-[9px] font-bold uppercase tracking-[0.16em]"
                style={{ color: accent.textVar }}
              >
                EMPTY
              </span>
              <span className="font-display font-black text-xl text-[var(--ink-primary)]">
                +
              </span>
            </div>
            <span className="font-mono-num text-[10px] tracking-[0.12em] text-[var(--ink-muted)]">
              Add Your First Title
            </span>
          </div>
        )}
      </Link>

      {/* Card body */}
      <div className="flex-1 p-4 flex flex-col justify-between gap-3">
        <div>
          <Link to={`/playlists/${playlist.id}`} className="block group/title">
            <h3 className="font-display font-black text-lg sm:text-xl tracking-[-0.03em] text-[var(--ink-primary)] leading-tight group-hover/title:underline decoration-2 underline-offset-4 truncate">
              {playlist.name}
            </h3>
          </Link>

          <p className="mt-1 text-[13px] leading-snug text-[var(--ink-secondary)] line-clamp-1">
            {playlist.description || 'Curated Personal Watch Reel Ready For Ranking.'}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono-num text-[10px] text-[var(--ink-muted)]">
            <span style={{ color: accent.textVar }}>
              {movieCount} {movieCount === 1 ? 'MOVIE' : 'MOVIES'}
            </span>
            <span aria-hidden="true">/</span>
            <span style={{ color: accent.textVar }}>
              {tvCount} {tvCount === 1 ? 'SERIES' : 'SERIES'}
            </span>
            <span aria-hidden="true">/</span>
            <span>{formatShortDate(playlist.updated_at)}</span>
          </div>
        </div>

        {/* Tactile actions */}
        <div className="flex items-center justify-between gap-2 pt-2.5 border-t-2 border-[var(--border-crisp)]">
          <Link
            to={`/playlists/${playlist.id}`}
            className="btn-3d btn-3d-lime px-3.5 py-1.5 text-[10px] uppercase tracking-wider"
            style={{
              backgroundColor: accent.solid,
              boxShadow: `0 1px 0 rgba(255,255,255,0.5) inset, 0 3px 0 0 ${accent.rim}, 0 8px 20px -6px ${accent.glow}`,
            }}
          >
            Open
            <ArrowUpRight size={13} strokeWidth={2.8} />
          </Link>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onCopy(playlist)}
              aria-label={`Copy ${playlist.name} watchlist text`}
              title="Copy watchlist"
              className="btn-3d btn-3d-surface w-8 h-8 !p-0"
            >
              <Copy size={14} strokeWidth={2.4} />
            </button>
            <button
              type="button"
              onClick={() => onEdit(playlist)}
              aria-label={`Edit ${playlist.name}`}
              title="Edit watchlist"
              className="btn-3d btn-3d-surface w-8 h-8 !p-0"
            >
              <Edit3 size={14} strokeWidth={2.4} />
            </button>
            <button
              type="button"
              onClick={() => onDelete(playlist)}
              aria-label={`Delete ${playlist.name}`}
              title="Delete watchlist"
              className="btn-3d btn-3d-surface w-8 h-8 !p-0 hover:!border-[#e63946] hover:!text-[#ff6b7a]"
            >
              <Trash2 size={14} strokeWidth={2.4} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
