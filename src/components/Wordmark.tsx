import React from 'react';
import { motion } from 'framer-motion';
import { ClapperboardMark } from './ClapperboardMark';

interface WordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  animated?: boolean;
}

export const Wordmark: React.FC<WordmarkProps> = ({ size = 'md', animated = true }) => {
  const sizes = {
    sm: { icon: 28, watch: 'text-[15px]', as: 'text-[10px] px-1.5 py-[2.5px]', gap: 'gap-1.5' },
    md: { icon: 34, watch: 'text-xl sm:text-[22px]', as: 'text-[11px] sm:text-xs px-2 py-0.5', gap: 'gap-2' },
    lg: { icon: 46, watch: 'text-3xl sm:text-4xl', as: 'text-base sm:text-lg px-3 py-1', gap: 'gap-2.5' },
  }[size];

  return (
    <motion.span
      className={`inline-flex items-center ${sizes.gap} select-none pr-0.5`}
      whileHover={animated ? { scale: 1.03 } : undefined}
      transition={{ type: 'spring', stiffness: 420, damping: 22 }}
    >
      <ClapperboardMark size={sizes.icon} animated={animated} />
      <span
        className={`font-display font-black uppercase tracking-[-0.055em] leading-none ${sizes.watch}`}
        style={{
          color: 'var(--ink-primary)',
          textShadow: '2px 2px 0 var(--bg-inset), 3px 3px 0 var(--accent-tangerine)',
        }}
      >
        WATCH
      </span>
      <motion.span
        className={`relative inline-flex items-center justify-center font-display font-black uppercase tracking-[0.02em] leading-none rounded-lg border-2 border-[#0c0f0e] ${sizes.as}`}
        style={{
          backgroundColor: 'var(--accent-lime)',
          color: '#0c0f0e',
          boxShadow:
            '0 1px 0 rgba(255,255,255,0.7) inset, 0 2.5px 0 0 var(--accent-lime-rim), 0 0 16px -2px var(--accent-lime-glow)',
          transform: 'rotate(-4deg)',
        }}
        whileHover={animated ? { rotate: 2, y: -1 } : undefined}
        transition={{ type: 'spring', stiffness: 460, damping: 18 }}
      >
        <span className="ink-sharp px-0.5">AS</span>
      </motion.span>
    </motion.span>
  );
};
