import type { AccentKey } from '../types';

export interface AccentToken {
  key: AccentKey;
  label: string;
  solid: string;
  textVar: string;
  solidLight: string;
  ink: string;
  glow: string;
  glowSoft: string;
  rim: string;
}

export const ACCENT_TOKENS: Record<AccentKey, AccentToken> = {
  lime: {
    key: 'lime',
    label: 'Phosphor Lime',
    solid: '#C8FF2E',
    textVar: 'var(--accent-lime-text)',
    solidLight: '#A8E000',
    ink: '#0C0F0E',
    glow: 'rgba(200, 255, 46, 0.45)',
    glowSoft: 'rgba(200, 255, 46, 0.16)',
    rim: '#82B500',
  },
  tangerine: {
    key: 'tangerine',
    label: 'Signal Tangerine',
    solid: '#FF5A26',
    textVar: 'var(--accent-tangerine-text)',
    solidLight: '#E8420E',
    ink: '#0C0F0E',
    glow: 'rgba(255, 90, 38, 0.45)',
    glowSoft: 'rgba(255, 90, 38, 0.16)',
    rim: '#B83208',
  },
  aqua: {
    key: 'aqua',
    label: 'CRT Aqua',
    solid: '#20E6D2',
    textVar: 'var(--accent-aqua-text)',
    solidLight: '#00B3A2',
    ink: '#0C0F0E',
    glow: 'rgba(32, 230, 210, 0.44)',
    glowSoft: 'rgba(32, 230, 210, 0.16)',
    rim: '#009E8E',
  },
  gold: {
    key: 'gold',
    label: 'Butter Gold',
    solid: '#FFD13B',
    textVar: 'var(--accent-gold-text)',
    solidLight: '#E0A800',
    ink: '#0C0F0E',
    glow: 'rgba(255, 209, 59, 0.44)',
    glowSoft: 'rgba(255, 209, 59, 0.16)',
    rim: '#BA8B00',
  },
  coral: {
    key: 'coral',
    label: 'Neon Coral',
    solid: '#FF6B7A',
    textVar: 'var(--accent-coral-text)',
    solidLight: '#E23D50',
    ink: '#0C0F0E',
    glow: 'rgba(255, 107, 122, 0.44)',
    glowSoft: 'rgba(255, 107, 122, 0.16)',
    rim: '#C03242',
  },
  mint: {
    key: 'mint',
    label: 'Electric Mint',
    solid: '#4DFF9E',
    textVar: 'var(--accent-aqua-text)',
    solidLight: '#0CC468',
    ink: '#0C0F0E',
    glow: 'rgba(77, 255, 158, 0.42)',
    glowSoft: 'rgba(77, 255, 158, 0.15)',
    rim: '#08AA56',
  },
};

export const ACCENT_KEYS: AccentKey[] = [
  'lime',
  'tangerine',
  'aqua',
  'gold',
  'coral',
  'mint',
];

export function getAccentToken(key?: string | null): AccentToken {
  if (key && key in ACCENT_TOKENS) {
    return ACCENT_TOKENS[key as AccentKey];
  }
  return ACCENT_TOKENS.lime;
}

export function pickNextAccent(existingCount: number): AccentKey {
  return ACCENT_KEYS[existingCount % ACCENT_KEYS.length];
}
