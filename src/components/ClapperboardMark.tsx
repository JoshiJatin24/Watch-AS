import React, { useId } from 'react';
import { motion } from 'framer-motion';

interface ClapperboardMarkProps {
  size?: number;
  animated?: boolean;
  clapping?: boolean;
  className?: string;
}

/**
 * Iconic vector Clapperboard brand mark for WATCH AS.
 * Crisp at every resolution from 16px favicons up to 512px app icons.
 */
export const ClapperboardMark: React.FC<ClapperboardMarkProps> = ({
  size = 32,
  animated = false,
  clapping = false,
  className = '',
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const armClip = `wa-arm-${uid}`;
  const barClip = `wa-bar-${uid}`;

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
      whileHover={animated ? { scale: 1.06 } : undefined}
      transition={{ type: 'spring', stiffness: 420, damping: 20 }}
    >
      <defs>
        <clipPath id={armClip}>
          <rect x="20" y="21" width="88" height="19" rx="5" />
        </clipPath>
        <clipPath id={barClip}>
          <path d="M22 57 Q22 50 29 50 L99 50 Q106 50 106 57 L106 64 L22 64 Z" />
        </clipPath>
      </defs>

      {/* Rounded App Badge Plate */}
      <rect
        x="4"
        y="4"
        width="120"
        height="120"
        rx="28"
        fill="#0d1514"
        stroke="#c8ff2e"
        strokeWidth="5"
      />

      {/* Clapper Arm (snaps subtly during loading or hover) */}
      <motion.g
        style={{ transformOrigin: '26px 46px' }}
        initial={{ rotate: -11 }}
        animate={clapping ? { rotate: [-18, 0, -14] } : { rotate: -11 }}
        whileHover={animated ? { rotate: -2 } : undefined}
        transition={
          clapping
            ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut' }
            : { type: 'spring', stiffness: 420, damping: 18 }
        }
      >
        <g clipPath={`url(#${armClip})`}>
          <rect x="20" y="21" width="88" height="19" fill="#0c0f0e" />
          <polygon points="18,42 32,19 46,19 32,42" fill="#ff5a26" />
          <polygon points="40,42 54,19 68,19 54,42" fill="#ffd13b" />
          <polygon points="62,42 76,19 90,19 76,42" fill="#c8ff2e" />
          <polygon points="84,42 98,19 112,19 98,42" fill="#20e6d2" />
        </g>
        <rect
          x="20"
          y="21"
          width="88"
          height="19"
          rx="5"
          fill="none"
          stroke="#0c0f0e"
          strokeWidth="3.5"
        />
      </motion.g>

      {/* Main Clapperboard Body */}
      <rect x="20" y="48" width="88" height="58" rx="9" fill="#15211f" />

      {/* Lower Striped Bar (perfectly clipped inside upper rim) */}
      <g clipPath={`url(#${barClip})`}>
        <rect x="20" y="48" width="88" height="17" fill="#0c0f0e" />
        <polygon points="20,66 32,48 45,48 33,66" fill="#c8ff2e" />
        <polygon points="41,66 53,48 66,48 54,66" fill="#ffd13b" />
        <polygon points="62,66 74,48 87,48 75,66" fill="#ff5a26" />
        <polygon points="83,66 95,48 108,48 96,66" fill="#20e6d2" />
      </g>

      {/* Outer Outline & Divider */}
      <rect
        x="20"
        y="48"
        width="88"
        height="58"
        rx="9"
        fill="none"
        stroke="#c8ff2e"
        strokeWidth="4"
      />
      <line x1="21" y1="64" x2="107" y2="64" stroke="#0c0f0e" strokeWidth="3.5" />
      <circle cx="30" cy="56" r="4" fill="#ffd13b" stroke="#0c0f0e" strokeWidth="2.2" />

      {/* Center Play Emblem */}
      <path
        d="M56 74.2 C56 71.9 58.5 70.5 60.5 71.7 L80 83.4 C82 84.6 82 87.6 80 88.8 L60.5 100.5 C58.5 101.7 56 100.3 56 98 Z"
        fill="#20e6d2"
        stroke="#0c0f0e"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M59.5 75.7 L74.5 84.7 L59.5 84.7 Z" fill="#a8fff6" opacity="0.55" />
    </motion.svg>
  );
};
