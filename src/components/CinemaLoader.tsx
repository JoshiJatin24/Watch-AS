import React from 'react';
import { motion } from 'framer-motion';
import { ClapperboardMark } from './ClapperboardMark';

interface CinemaLoaderProps {
  label?: string;
  compact?: boolean;
}

export const CinemaLoader: React.FC<CinemaLoaderProps> = ({
  label = 'Loading Reel',
  compact = false,
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center ${
        compact ? 'py-6 gap-3' : 'py-16 gap-5'
      }`}
      role="status"
      aria-live="polite"
    >
      <div className="relative flex items-center justify-center">
        {/* Ambient lime glow (pure radial gradient — zero GPU blur lag) */}
        <div
          aria-hidden="true"
          className="absolute w-24 h-24 rounded-full opacity-75"
          style={{ background: 'radial-gradient(circle, var(--accent-lime-glow) 0%, transparent 70%)' }}
        />
        <ClapperboardMark size={compact ? 48 : 68} clapping className="relative" />
      </div>
      <div className="flex items-center gap-2 font-mono-num text-xs uppercase tracking-[0.2em] text-[var(--ink-secondary)]">
        <span>{label}</span>
        <motion.span
          animate={{ opacity: [1, 0.2, 1] }}
          transition={{ duration: 1.1, repeat: Infinity }}
          className="inline-block w-2 h-2 rounded-full"
          style={{ backgroundColor: 'var(--accent-lime)' }}
        />
      </div>
    </div>
  );
};

export const PosterSkeletonRow: React.FC<{ count?: number }> = ({ count = 6 }) => {
  return (
    <div className="poster-scroller" aria-hidden="true">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="shrink-0 w-[168px] sm:w-[218px] space-y-3">
          <div className="skeleton-cinema w-full aspect-[2/3] rounded-2xl" />
          <div className="skeleton-cinema h-4 w-4/5 rounded-md" />
          <div className="skeleton-cinema h-3 w-1/2 rounded-md" />
        </div>
      ))}
    </div>
  );
};
