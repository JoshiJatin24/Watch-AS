import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { BarChart3, CalendarDays, Compass, Newspaper } from 'lucide-react';
import type { TmdbMediaItem } from '../types';
import { SuggestorTab } from '../components/discover/SuggestorTab';
import { WatchHistoryTab } from '../components/discover/WatchHistoryTab';
import { WatchCalendarView } from '../components/discover/WatchCalendarView';
import { NewsTab } from '../components/discover/NewsTab';

interface DiscoverHistoryPageProps {
  onAddMediaToPlaylist: (media: TmdbMediaItem) => void;
}

type ActiveTab = 'suggestor' | 'history' | 'calendar' | 'news';

const FEATURE_TABS: Array<{
  id: ActiveTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ size?: number; strokeWidth?: number }>;
}> = [
  {
    id: 'suggestor',
    label: 'Movies & Series Suggestor',
    shortLabel: 'Suggestor',
    icon: Compass,
  },
  {
    id: 'history',
    label: 'Watch History & Stats',
    shortLabel: 'History & Stats',
    icon: BarChart3,
  },
  {
    id: 'calendar',
    label: 'Watch Calendar',
    shortLabel: 'Calendar',
    icon: CalendarDays,
  },
  {
    id: 'news',
    label: 'Entertainment News',
    shortLabel: 'News',
    icon: Newspaper,
  },
];

export const DiscoverHistoryPage: React.FC<DiscoverHistoryPageProps> = ({
  onAddMediaToPlaylist,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: ActiveTab =
    rawTab === 'history'
      ? 'history'
      : rawTab === 'calendar'
        ? 'calendar'
        : rawTab === 'news'
          ? 'news'
          : 'suggestor';

  const setActiveTab = (tab: ActiveTab) => {
    setSearchParams({ tab }, { replace: true });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-16 space-y-8">
      {/* Centered Feature banner using exact /bg-banner.jpg asset */}
      <section
        aria-label="Feature Navigation"
        className="discover-nav-banner-bg rounded-[30px] border-2 border-[#ffd13b]/55 px-4 sm:px-8 py-8 sm:py-10 flex items-center justify-center"
      >
        <div
          role="tablist"
          aria-label="Feature Sections"
          className="grid grid-cols-2 sm:inline-flex sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-center gap-2 sm:gap-2.5 p-2 rounded-2xl border-2 border-[#ffd13b]/55 bg-[#0b1010]/90 w-full sm:w-auto"
          style={{
            boxShadow:
              '0 1px 0 rgba(255,255,255,0.12) inset, 0 6px 0 0 #050808, 0 0 32px -8px rgba(255,209,59,0.42)',
          }}
        >
          {FEATURE_TABS.map((tab) => {
            const active = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className="relative inline-flex items-center justify-center min-h-[44px] sm:h-11 sm:min-w-[155px] lg:min-w-[190px] px-3 sm:px-4 lg:px-5 rounded-xl font-display font-black text-[10.5px] sm:text-[12px] tracking-[0.02em] whitespace-nowrap cursor-pointer transition-[transform,color] duration-150 hover:-translate-y-0.5 active:translate-y-0.5"
                style={{
                  color: active ? '#0c0f0e' : '#f6f2e8',
                  textShadow: active
                    ? '0 1px 0 rgba(255,255,255,0.35)'
                    : '0 2px 6px rgba(0,0,0,0.9)',
                }}
              >
                {active && (
                  <motion.span
                    layoutId="feature-tab-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute inset-0 rounded-xl border-2 border-[#0c0f0e]"
                    style={{
                      backgroundColor: 'var(--accent-lime)',
                      boxShadow:
                        '0 1px 0 rgba(255,255,255,0.65) inset, 0 3px 0 0 var(--accent-lime-rim), 0 0 22px -3px var(--accent-lime-glow)',
                    }}
                  />
                )}
                <span className="relative z-10 inline-flex items-center justify-center gap-1.5 px-1">
                  <Icon size={14} strokeWidth={2.6} />
                  <span className="hidden md:inline">{tab.label}</span>
                  <span className="inline md:hidden">{tab.shortLabel}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Instant Enter-Only Tab Transition */}
      <motion.div
        key={activeTab}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
      >
        {activeTab === 'suggestor' ? (
          <SuggestorTab onAddMediaToPlaylist={onAddMediaToPlaylist} />
        ) : activeTab === 'history' ? (
          <WatchHistoryTab />
        ) : activeTab === 'calendar' ? (
          <WatchCalendarView />
        ) : (
          <NewsTab />
        )}
      </motion.div>
    </div>
  );
};
