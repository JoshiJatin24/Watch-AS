import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BarChart3,
  CalendarDays,
  ChevronDown,
  Clapperboard,
  Clock,
  EyeOff,
  Film,
  Tag,
  Tv,
} from 'lucide-react';
import type {
  EpisodeProgressRecord,
  MediaType,
  MovieWatchLogRecord,
  TmdbDetailedMetadata,
} from '../../types';
import {
  fetchMediaDetailedMetadata,
  getCachedMediaMetadata,
  isTmdbConfigured,
} from '../../lib/tmdb';
import {
  formatDurationCompact,
  getCurrentIstYearMonth,
  MONTH_NAMES,
  MONTH_SHORT,
} from '../../lib/dateTz';
import { aggregateGenresFromMediaRecords } from '../../lib/genreRanking';

const MIN_YEAR = 2025;
const MAX_YEAR = 2150;

const YEAR_OPTIONS: number[] = Array.from(
  { length: MAX_YEAR - MIN_YEAR + 1 },
  (_, i) => MIN_YEAR + i
);

const GENRE_BAR_COLORS = [
  'var(--accent-lime)',
  'var(--accent-aqua)',
  'var(--accent-gold)',
  'var(--accent-tangerine)',
  'var(--accent-coral)',
  '#4DFF9E',
];

type MonthSelection = 'all' | number; // 'all' or 0..11

type PeriodAvailability = 'has_activity' | 'no_activity' | 'not_visible';

interface YearlyViewingReportProps {
  visibleEpisodes: EpisodeProgressRecord[];
  visibleMovies: MovieWatchLogRecord[];
}

function compareYm(y1: number, m1: number, y2: number, m2: number): number {
  if (y1 !== y2) return y1 - y2;
  return m1 - m2;
}

function parseYm(isoDate: string): { year: number; month: number } | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  if (!Number.isFinite(year) || month < 0 || month > 11) return null;
  return { year, month };
}

export const YearlyViewingReport: React.FC<YearlyViewingReportProps> = ({
  visibleEpisodes,
  visibleMovies,
}) => {
  const currentYm = useMemo(() => getCurrentIstYearMonth(), []);
  const defaultYear = Math.min(MAX_YEAR, Math.max(MIN_YEAR, currentYm.year));

  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
  const [selectedMonth, setSelectedMonth] = useState<MonthSelection>('all');

  const reportRef = useRef<HTMLElement>(null);
  const pendingScrollRef = useRef(false);

  // Always start at the very top of the report when opening a month from Monthly Breakdown,
  // returning to All Year, or switching year/month — guaranteed even when layout height shrinks.
  const scrollReportToTop = useCallback(() => {
    const el = reportRef.current;
    if (!el) return;
    const targetTop = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 92);
    window.scrollTo({ top: targetTop, behavior: 'instant' });
  }, []);

  const requestScrollToTop = useCallback(() => {
    pendingScrollRef.current = true;
    scrollReportToTop();
  }, [scrollReportToTop]);

  useEffect(() => {
    if (!pendingScrollRef.current) return;
    pendingScrollRef.current = false;
    const raf = window.requestAnimationFrame(scrollReportToTop);
    const timer = window.setTimeout(scrollReportToTop, 200);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [selectedYear, selectedMonth, scrollReportToTop]);

  const handleOpenMonth = useCallback(
    (monthIdx: number) => {
      setSelectedMonth(monthIdx);
      requestScrollToTop();
    },
    [requestScrollToTop]
  );

  const handleBackToAllYear = useCallback(() => {
    setSelectedMonth('all');
    requestScrollToTop();
  }, [requestScrollToTop]);

  // Cached TMDB metadata for accurate genre aggregation
  const [metadataMap, setMetadataMap] = useState<Record<string, TmdbDetailedMetadata>>({});
  const metaInFlightRef = useRef<Set<string>>(new Set());

  // Determine earliest calendar-visible activity date for honest "Not Visible" vs "No Recorded Activity"
  const earliestYm = useMemo<{ year: number; month: number } | null>(() => {
    let earliest: { year: number; month: number } | null = null;
    const consider = (dateStr: string | null) => {
      if (!dateStr) return;
      const ym = parseYm(dateStr);
      if (!ym) return;
      if (!earliest || compareYm(ym.year, ym.month, earliest.year, earliest.month) < 0) {
        earliest = ym;
      }
    };
    for (const ep of visibleEpisodes) consider(ep.watched_on);
    for (const mv of visibleMovies) consider(mv.watched_on);
    return earliest;
  }, [visibleEpisodes, visibleMovies]);

  // Filter calendar-visible records strictly to the selected year & month
  const periodData = useMemo(() => {
    const matchesPeriod = (dateStr: string | null): boolean => {
      if (!dateStr) return false;
      const ym = parseYm(dateStr);
      if (!ym || ym.year !== selectedYear) return false;
      if (selectedMonth !== 'all' && ym.month !== selectedMonth) return false;
      return true;
    };

    const eps = visibleEpisodes.filter((ep) => matchesPeriod(ep.watched_on));
    const movies = visibleMovies.filter((mv) => matchesPeriod(mv.watched_on));

    const uniqueTitlesMap = new Map<
      string,
      { key: string; tmdbId: number; mediaType: MediaType; title: string }
    >();
    const seriesIds = new Set<number>();
    const activeDates = new Set<string>();
    let totalMinutes = 0;

    for (const mv of movies) {
      if (mv.watched_on) activeDates.add(mv.watched_on.slice(0, 10));
      totalMinutes += mv.runtime_minutes || 0;
      const key = `movie:${mv.tmdb_id}`;
      if (!uniqueTitlesMap.has(key)) {
        uniqueTitlesMap.set(key, {
          key,
          tmdbId: mv.tmdb_id,
          mediaType: 'movie',
          title: mv.title,
        });
      }
    }

    for (const ep of eps) {
      if (ep.watched_on) activeDates.add(ep.watched_on.slice(0, 10));
      totalMinutes += ep.runtime_minutes || 0;
      seriesIds.add(ep.series_tmdb_id);
      const key = `tv:${ep.series_tmdb_id}`;
      if (!uniqueTitlesMap.has(key)) {
        uniqueTitlesMap.set(key, {
          key,
          tmdbId: ep.series_tmdb_id,
          mediaType: 'tv',
          title: ep.series_title,
        });
      }
    }

    // 12-month breakdown for the selected year (shown in All Year view)
    const months = Array.from({ length: 12 }, (_, mIdx) => ({
      monthIndex: mIdx,
      label: MONTH_NAMES[mIdx],
      shortLabel: MONTH_SHORT[mIdx],
      movies: 0,
      episodes: 0,
      total: 0,
      isFuture: compareYm(selectedYear, mIdx, currentYm.year, currentYm.month) > 0,
    }));

    for (const mv of visibleMovies) {
      const ym = mv.watched_on ? parseYm(mv.watched_on) : null;
      if (ym && ym.year === selectedYear) {
        months[ym.month].movies += 1;
        months[ym.month].total += 1;
      }
    }
    for (const ep of visibleEpisodes) {
      const ym = ep.watched_on ? parseYm(ep.watched_on) : null;
      if (ym && ym.year === selectedYear) {
        months[ym.month].episodes += 1;
        months[ym.month].total += 1;
      }
    }

    const activeMonthsCount = months.filter((m) => m.total > 0).length;
    const peakMonth = months.reduce(
      (best, cur) => (cur.total > best.total ? cur : best),
      months[0]
    );
    const uniqueMovies = new Set(movies.map((m) => m.tmdb_id)).size;

    return {
      uniqueMovies,
      uniqueSeries: seriesIds.size,
      episodesWatched: eps.length,
      totalActivity: movies.length + eps.length,
      totalMinutes,
      activeDays: activeDates.size,
      uniqueTitles: Array.from(uniqueTitlesMap.values()),
      months,
      activeMonthsCount,
      peakMonth: peakMonth && peakMonth.total > 0 ? peakMonth : null,
    };
  }, [visibleEpisodes, visibleMovies, selectedYear, selectedMonth, currentYm]);

  // Exact availability state: Has Activity vs No Recorded Activity vs Not Visible
  const availability = useMemo<PeriodAvailability>(() => {
    if (periodData.totalActivity > 0) return 'has_activity';

    if (selectedMonth === 'all') {
      if (selectedYear > currentYm.year) return 'not_visible';
    } else if (compareYm(selectedYear, selectedMonth, currentYm.year, currentYm.month) > 0) {
      return 'not_visible';
    }

    if (!earliestYm) return 'not_visible';

    if (selectedMonth === 'all') {
      if (selectedYear < earliestYm.year) return 'not_visible';
    } else if (compareYm(selectedYear, selectedMonth, earliestYm.year, earliestYm.month) < 0) {
      return 'not_visible';
    }

    return 'no_activity';
  }, [periodData.totalActivity, selectedYear, selectedMonth, currentYm, earliestYm]);

  // Lazily fetch TMDB genres for unique titles in this period (reuses localStorage cache)
  const titleSig = useMemo(
    () =>
      periodData.uniqueTitles
        .map((t) => t.key)
        .sort()
        .join('|'),
    [periodData.uniqueTitles]
  );

  useEffect(() => {
    if (periodData.uniqueTitles.length === 0) return;

    const immediate: Record<string, TmdbDetailedMetadata> = {};
    const missing: typeof periodData.uniqueTitles = [];

    for (const t of periodData.uniqueTitles) {
      if (metadataMap[t.key]) continue;
      const cached = getCachedMediaMetadata(t.tmdbId, t.mediaType);
      if (cached && Array.isArray(cached.genres)) {
        immediate[t.key] = cached;
      } else if (isTmdbConfigured && !metaInFlightRef.current.has(t.key)) {
        missing.push(t);
      }
    }

    if (Object.keys(immediate).length > 0) {
      setMetadataMap((prev) => ({ ...prev, ...immediate }));
    }

    if (missing.length === 0) return;

    let cancelled = false;
    const activeSet = metaInFlightRef.current;
    missing.forEach((m) => activeSet.add(m.key));

    void (async () => {
      const batch: Record<string, TmdbDetailedMetadata> = {};
      for (let i = 0; i < missing.length; i += 3) {
        if (cancelled) break;
        const chunk = missing.slice(i, i + 3);
        const settled = await Promise.allSettled(
          chunk.map((m) => fetchMediaDetailedMetadata(m.tmdbId, m.mediaType))
        );
        settled.forEach((res, idx) => {
          const item = chunk[idx];
          if (res.status === 'fulfilled') batch[item.key] = res.value;
          activeSet.delete(item.key);
        });
      }
      if (!cancelled && Object.keys(batch).length > 0) {
        setMetadataMap((prev) => ({ ...prev, ...batch }));
      }
    })();

    return () => {
      cancelled = true;
      missing.forEach((m) => activeSet.delete(m.key));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [titleSig]);

  // Top genres for selected period — strictly descending by actual numerical count
  const topGenres = useMemo(() => {
    const records: Array<{ genres: Array<{ id: number; name: string }> }> = [];
    for (const t of periodData.uniqueTitles) {
      const meta = metadataMap[t.key];
      if (!meta || !Array.isArray(meta.genres)) continue;
      records.push({ genres: meta.genres });
    }
    return aggregateGenresFromMediaRecords(records, 6);
  }, [periodData.uniqueTitles, metadataMap]);

  const periodLabel =
    selectedMonth === 'all'
      ? `All Year · ${selectedYear}`
      : `${MONTH_NAMES[selectedMonth]} ${selectedYear}`;

  const peakMonthTotal = Math.max(1, ...periodData.months.map((m) => m.total));

  const statItems = [
    {
      label: 'Movies Watched',
      value: periodData.uniqueMovies,
      icon: Film,
      accent: '#c8ff2e',
      rim: '#7ea800',
      sub: periodData.uniqueMovies === 1 ? '1 Unique Film' : `${periodData.uniqueMovies} Unique Films`,
    },
    {
      label: 'Series Watched',
      value: periodData.uniqueSeries,
      icon: Clapperboard,
      accent: '#20e6d2',
      rim: '#009c8d',
      sub: periodData.uniqueSeries === 1 ? '1 Active Series' : `${periodData.uniqueSeries} Active Series`,
    },
    {
      label: 'Episodes Watched',
      value: periodData.episodesWatched,
      icon: Tv,
      accent: '#ffd13b',
      rim: '#b98900',
      sub: periodData.episodesWatched === 1 ? '1 Logged Episode' : 'Logged Episodes',
    },
    {
      label: 'Watch Time',
      value: formatDurationCompact(periodData.totalMinutes),
      icon: Clock,
      accent: '#ff7a4d',
      rim: '#b83208',
      sub: `${periodData.activeDays} Active ${periodData.activeDays === 1 ? 'Day' : 'Days'}`,
    },
  ];

  const renderGenresPanel = (isFullWidth: boolean) => (
    <div
      className={`min-w-0 w-full overflow-hidden rounded-[22px] border-2 border-[#314541] bg-[#0a1211]/95 p-5 sm:p-6 flex flex-col gap-5 ${
        isFullWidth ? '' : 'lg:col-span-5'
      }`}
      style={{ boxShadow: '0 6px 0 0 #070a09' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#223532] pb-3.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="shrink-0 w-8 h-8 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center"
            style={{
              backgroundColor: 'var(--accent-lime)',
              color: '#0c0f0e',
              boxShadow: '0 2px 0 0 #7ea800',
            }}
          >
            <Tag size={14} strokeWidth={2.6} />
          </span>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-sm sm:text-base text-[#f6f2e8] leading-tight">
              Most Watched Genres
            </h3>
            <p className="text-[11px] text-[#92a8a0]">Ranked Highest To Lowest</p>
          </div>
        </div>
        {topGenres.length > 0 && (
          <span className="font-mono-num text-[10.5px] font-bold px-2.5 py-1 rounded-lg border border-[#314541] bg-[#101a19] text-[#c8ff2e] shrink-0">
            Top {topGenres.length}
          </span>
        )}
      </div>

      {topGenres.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#314541] bg-[#0d1615] p-6 text-center text-xs text-[#92a8a0] leading-relaxed">
          Genre Rankings Populate Automatically From TMDB Metadata For Visible Titles.
        </div>
      ) : (
        <div
          className={`min-w-0 ${
            isFullWidth
              ? 'grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4'
              : 'space-y-3.5'
          }`}
        >
          {topGenres.map((genre, idx) => {
            const color = GENRE_BAR_COLORS[idx % GENRE_BAR_COLORS.length];
            const rankLabel = String(idx + 1).padStart(2, '0');
            return (
              <div key={genre.id} className="space-y-1.5 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2.5 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="shrink-0 font-mono-num text-[10px] font-bold w-6 h-5 rounded-md border border-[#0c0f0e] inline-flex items-center justify-center"
                      style={{
                        backgroundColor: idx === 0 ? color : '#14201e',
                        color: idx === 0 ? '#0c0f0e' : color,
                        borderColor: idx === 0 ? '#0c0f0e' : '#2f4540',
                      }}
                    >
                      {rankLabel}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-[#f6f2e8] truncate">
                      {genre.name}
                    </span>
                  </div>
                  <span
                    className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#121c1a] border border-[#2a3f3a] shrink-0"
                    style={{ color }}
                  >
                    {genre.count}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#121c1b] border border-[#263834] overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${genre.percent}%` }}
                    transition={{ duration: 0.38, delay: idx * 0.04, ease: 'easeOut' }}
                    className="h-full rounded-full"
                    style={{ backgroundColor: color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <section
      ref={reportRef}
      aria-label="Yearly Viewing Report"
      className="relative insights-cinema-bg scroll-mt-24 rounded-[28px] sm:rounded-[32px] border-2 border-[#ffd13b]/50 p-5 sm:p-7 lg:p-8 space-y-6 min-w-0 w-full overflow-hidden"
    >
      {/* Subtle Top Gold Cinema Accent Rail */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-10 right-10 h-[3px] rounded-b-full bg-[#ffd13b]/80"
      />

      {/* Header & Period Selectors */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 border-b-2 border-[#2b3f3b] pb-5 min-w-0">
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className="shrink-0 w-12 h-12 sm:w-13 sm:h-13 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center"
            style={{
              backgroundColor: 'var(--accent-gold)',
              color: '#0c0f0e',
              boxShadow: '0 4px 0 0 #9f7500',
            }}
          >
            <BarChart3 size={22} strokeWidth={2.6} />
          </div>
          <div className="min-w-0 space-y-1">
            <p className="font-mono-num text-[11px] font-bold tracking-[0.04em] text-[#ffd13b]">
              Yearly Viewing Report
            </p>
            <h2 className="font-display font-black text-2xl sm:text-3xl lg:text-[2.15rem] text-[#f6f2e8] leading-tight break-words">
              {periodLabel}
            </h2>
            <p className="text-xs text-[#9cb2aa]">
              {selectedMonth === 'all'
                ? 'Overview Of Your Calendar-Visible Movies, Series, And Viewing Time.'
                : `Detailed Breakdown Strictly For ${periodLabel}.`}
            </p>
          </div>
        </div>

        {/* Labeled Year (2025-2150) & Month Controls */}
        <div className="grid grid-cols-2 sm:flex sm:items-end gap-3 w-full lg:w-auto shrink-0">
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="yearly-report-year"
              className="block font-mono-num text-[10px] font-bold text-[#ffd13b]"
            >
              Year
            </label>
            <div className="relative">
              <select
                id="yearly-report-year"
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(Number(e.target.value));
                  requestScrollToTop();
                }}
                className="input-3d !py-2.5 !pl-3.5 !pr-9 !text-xs font-mono-num font-bold appearance-none cursor-pointer w-full sm:w-[122px] [color-scheme:dark]"
              >
                {YEAR_OPTIONS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={14}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#ffd13b]"
              />
            </div>
          </div>

          <div className="space-y-1 min-w-0">
            <label
              htmlFor="yearly-report-month"
              className="block font-mono-num text-[10px] font-bold text-[#20e6d2]"
            >
              Month
            </label>
            <div className="relative">
              <select
                id="yearly-report-month"
                value={selectedMonth}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedMonth(val === 'all' ? 'all' : Number(val));
                  requestScrollToTop();
                }}
                className="input-3d !py-2.5 !pl-3.5 !pr-9 !text-xs font-semibold appearance-none cursor-pointer w-full sm:w-[158px] [color-scheme:dark]"
              >
                <option value="all">All Year</option>
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={idx}>
                    {name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={14}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#20e6d2]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Return button when drilled into a single month */}
      {selectedMonth !== 'all' && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBackToAllYear}
            className="btn-3d btn-3d-surface h-9 px-3.5 text-xs font-semibold"
          >
            <ArrowLeft size={14} />
            Back To All Year ({selectedYear})
          </button>
        </div>
      )}

      {/* Animated Report Body */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${selectedYear}-${selectedMonth}-${availability}`}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          className="space-y-5 min-w-0"
        >
          {availability === 'not_visible' ? (
            <div className="rounded-[22px] border-2 border-dashed border-[#3b524d] bg-[#0a1211]/92 py-14 px-5 text-center space-y-3">
              <div className="mx-auto w-13 h-13 rounded-2xl border-2 border-[#314541] bg-[#101a19] flex items-center justify-center text-[#ffd13b]">
                <EyeOff size={23} />
              </div>
              <p className="font-display font-black text-2xl sm:text-3xl text-[#f6f2e8] tracking-tight">
                Not Visible
              </p>
              <p className="text-xs sm:text-sm text-[#a6bbb3] max-w-md mx-auto leading-relaxed">
                {selectedYear > currentYm.year ||
                (selectedMonth !== 'all' &&
                  compareYm(selectedYear, selectedMonth, currentYm.year, currentYm.month) > 0)
                  ? `Viewing Records For ${periodLabel} Are Unavailable Because This Period Has Not Occurred Yet.`
                  : `No Calendar-Visible Viewing Records Are Available For ${periodLabel}.`}
              </p>
            </div>
          ) : availability === 'no_activity' ? (
            <div className="rounded-[22px] border-2 border-[#2b3f3b] bg-[#0a1211]/92 py-12 px-5 text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl border-2 border-[#2b3f3b] bg-[#101a19] flex items-center justify-center text-[#20e6d2]">
                <CalendarDays size={21} />
              </div>
              <p className="font-display font-bold text-lg sm:text-xl text-[#f6f2e8]">
                No Recorded Activity For {periodLabel}
              </p>
              <p className="text-xs text-[#9cb2aa] max-w-md mx-auto leading-relaxed">
                This Period Falls Within Your Active Viewing Timeline, With No Visible Calendar Entries Logged.
              </p>
            </div>
          ) : (
            <>
              {/* 4 Balanced KPI Stat Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 min-w-0">
                {statItems.map((stat, idx) => {
                  const Icon = stat.icon;
                  return (
                    <motion.div
                      key={stat.label}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, delay: idx * 0.03 }}
                      className="relative min-w-0 w-full overflow-hidden rounded-[22px] border-2 bg-[#0a1211]/95 p-4 sm:p-5 flex flex-col justify-between gap-4"
                      style={{
                        borderColor: `${stat.accent}66`,
                        boxShadow: '0 6px 0 0 #070a09',
                      }}
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 left-5 right-5 h-[3px] rounded-b-full"
                        style={{ backgroundColor: stat.accent }}
                      />

                      <div className="flex items-start justify-between gap-2 min-w-0 pt-0.5">
                        <span className="text-xs font-semibold text-[#e2ece7] leading-snug break-words">
                          {stat.label}
                        </span>
                        <span
                          className="shrink-0 w-9 h-9 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center"
                          style={{
                            backgroundColor: stat.accent,
                            color: '#0c0f0e',
                            boxShadow: `0 2.5px 0 0 ${stat.rim}`,
                          }}
                        >
                          <Icon size={16} strokeWidth={2.6} />
                        </span>
                      </div>

                      <div className="space-y-1 min-w-0">
                        <p
                          className="font-display font-black text-3xl sm:text-[2.15rem] leading-none tracking-[-0.03em] truncate"
                          style={{ color: stat.accent }}
                        >
                          {stat.value}
                        </p>
                        <p className="text-[11px] font-medium text-[#95aba3] truncate">
                          {stat.sub}
                        </p>
                      </div>
                    </motion.div>
                  );
                })}
              </div>

              {/* Main Visual Grid: All Year pairs Monthly Breakdown + Genres; Single Month uses clean full-width Genres */}
              {selectedMonth === 'all' ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 min-w-0">
                  {/* Monthly Breakdown Chart */}
                  <div
                    className="min-w-0 w-full overflow-hidden lg:col-span-7 rounded-[22px] border-2 border-[#314541] bg-[#0a1211]/95 p-5 sm:p-6 flex flex-col justify-between gap-5"
                    style={{ boxShadow: '0 6px 0 0 #070a09' }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#223532] pb-3.5 min-w-0">
                      <div className="space-y-0.5 min-w-0">
                        <h3 className="font-display font-bold text-sm sm:text-base text-[#f6f2e8]">
                          Monthly Breakdown · {selectedYear}
                        </h3>
                        <p className="text-[11px] text-[#92a8a0]">
                          Click Any Month To Open Its Detailed Report
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-semibold shrink-0">
                        <span className="inline-flex items-center gap-1.5 text-[#c8ff2e]">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-[#c8ff2e]" />
                          Movies
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[#20e6d2]">
                          <span className="w-2.5 h-2.5 rounded-[3px] bg-[#20e6d2]" />
                          Episodes
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 sm:gap-2.5 pt-1 items-end min-w-0">
                      {periodData.months.map((m) => {
                        const isPeak =
                          periodData.peakMonth &&
                          periodData.peakMonth.monthIndex === m.monthIndex;
                        return (
                          <button
                            key={m.monthIndex}
                            type="button"
                            onClick={() => handleOpenMonth(m.monthIndex)}
                            title={`${m.label} ${selectedYear}: ${m.movies} Movies, ${m.episodes} Episodes`}
                            className="flex flex-col items-center gap-1.5 group cursor-pointer min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ffd13b] rounded-lg"
                          >
                            <span
                              className={`font-mono-num text-[10px] font-bold h-4 leading-none flex items-center ${
                                isPeak
                                  ? 'text-[#ffd13b]'
                                  : m.total > 0
                                    ? 'text-[#d9e5df]'
                                    : 'text-[#627a73]'
                              }`}
                            >
                              {m.total > 0 ? m.total : m.isFuture ? '—' : '0'}
                            </span>
                            <div
                              className={`w-full h-28 sm:h-32 rounded-xl border transition-all flex flex-col justify-end overflow-hidden p-[3px] ${
                                isPeak
                                  ? 'bg-[#151d17] border-[#ffd13b]/80'
                                  : 'bg-[#111b1a] border-[#263a36] group-hover:border-[#ffd13b]/80 group-hover:-translate-y-0.5'
                              }`}
                            >
                              {m.episodes > 0 && (
                                <div
                                  className="w-full rounded-t-[5px]"
                                  style={{
                                    height: `${(m.episodes / peakMonthTotal) * 100}%`,
                                    backgroundColor: 'var(--accent-aqua)',
                                  }}
                                />
                              )}
                              {m.movies > 0 && (
                                <div
                                  className={`w-full ${
                                    m.episodes > 0 ? 'rounded-b-[5px]' : 'rounded-[5px]'
                                  }`}
                                  style={{
                                    height: `${(m.movies / peakMonthTotal) * 100}%`,
                                    backgroundColor: 'var(--accent-lime)',
                                  }}
                                />
                              )}
                            </div>
                            <span
                              className={`text-[10.5px] font-semibold transition-colors ${
                                isPeak
                                  ? 'text-[#ffd13b]'
                                  : 'text-[#9ab0a8] group-hover:text-[#f6f2e8]'
                              }`}
                            >
                              {m.shortLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Subtle Summary Footer Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#223532] text-[11px] font-mono-num">
                      <span className="text-[#9cb2aa]">
                        Active Months:{' '}
                        <strong className="text-[#f6f2e8]">
                          {periodData.activeMonthsCount} / 12
                        </strong>
                      </span>
                      {periodData.peakMonth && (
                        <span className="text-[#9cb2aa]">
                          Peak:{' '}
                          <strong className="text-[#ffd13b]">
                            {periodData.peakMonth.label} ({periodData.peakMonth.total})
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Most Watched Genres Side Card */}
                  {renderGenresPanel(false)}
                </div>
              ) : (
                renderGenresPanel(true)
              )}
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
};
