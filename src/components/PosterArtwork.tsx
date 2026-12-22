import React, { useState } from 'react';
import { getPosterUrl } from '../lib/tmdb';
import type { MediaType } from '../types';

interface PosterArtworkProps {
  posterPath: string | null | undefined;
  title: string;
  mediaType?: MediaType;
  size?: 'w185' | 'w342' | 'w500' | 'w780';
  className?: string;
  loading?: 'lazy' | 'eager';
}

export const PosterArtwork: React.FC<PosterArtworkProps> = ({
  posterPath,
  title,
  mediaType = 'movie',
  size = 'w500',
  className = '',
  loading = 'lazy',
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = getPosterUrl(posterPath, size);
  const failed = Boolean(url && failedUrl === url);

  if (!url || failed) {
    return (
      <div
        className={`relative flex flex-col justify-between p-3.5 overflow-hidden select-none ${className}`}
        style={{
          backgroundColor: 'var(--bg-inset)',
          backgroundImage:
            mediaType === 'tv'
              ? 'radial-gradient(circle at 80% 18%, var(--accent-aqua-soft), transparent 60%)'
              : 'radial-gradient(circle at 80% 18%, var(--accent-tangerine-soft), transparent 60%)',
        }}
        role="img"
        aria-label={`${title} poster unavailable`}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className="font-mono-num text-[10px] font-bold uppercase tracking-[0.14em] px-1.5 py-0.5 rounded border border-[#0c0f0e]"
            style={{
              backgroundColor:
                mediaType === 'tv' ? 'var(--accent-aqua)' : 'var(--accent-tangerine)',
              color: '#0c0f0e',
            }}
          >
            {mediaType === 'tv' ? 'TV' : 'FILM'}
          </span>
          <span className="font-mono-num text-[9px] uppercase tracking-[0.14em] text-[var(--ink-muted)]">
            NO ART
          </span>
        </div>

        <p
          className="font-display font-bold text-xs sm:text-sm leading-snug line-clamp-4"
          style={{ color: 'var(--ink-primary)' }}
        >
          {title}
        </p>

        <div className="flex items-center gap-1" aria-hidden="true">
          <span className="h-1.5 flex-1 rounded-full bg-[var(--border-strong)]" />
          <span
            className="h-1.5 w-3 rounded-full"
            style={{ backgroundColor: 'var(--accent-lime)' }}
          />
        </div>
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={title}
      loading={loading}
      decoding="async"
      onError={() => setFailedUrl(url)}
      className={`object-cover ${className}`}
    />
  );
};
