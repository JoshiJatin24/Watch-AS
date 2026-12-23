import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BarChart3,
  CalendarDays,
  CalendarOff,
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
import { PosterArtwork } from '../PosterArtwork';

const MIN_YEAR = 2025;
const MAX_YEAR = 2150;

const YEAR_OPTIONS: number[] = Array.from(
  { length: MAX_YEAR - MIN_YEAR + 1 },
  (_, i) => MIN_YEAR + i
);

type MonthSelection = 'all' | number; // 'all' or 0..11

type PeriodAvailability = 'has_activity' | 'no_activity' | 'not_visible';

interface YearlyViewingReportProps {
  visibleEpisodes: EpisodeProgressRecord[];
  visibleMovies: MovieWatchLogRecord[];
  hiddenCount: number;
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
  hiddenCount,
}) => {
  const currentYm = useMemo(() => getCurrentIstYearMonth(), []);
  const defaultYear = Math.min(MAX_YEAR, Math.max(MIN_YEAR, currentYm.year));

  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
  const [selectedMonth, setSelectedMonth] = useState<MonthSelection>('all');

  const reportRef = useRef<HTMLElement>(null);
  const pendingScrollRef = useRef(false);

  // Always start at the very top of the report when opening a month from Monthly breakdown,
  // returning to All year, or switching year/month — guaranteed even when layout height shrinks.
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
    // Re-apply once AnimatePresence mode="wait" completes the swap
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

  // Determine earliest calendar-visible activity date for honest "Not visible" vs "No recorded activity"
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
    const seriesStatsMap = new Map<
      number,
      {
        seriesId: number;
        title: string;
        posterPath: string | null;
        episodesCount: number;
        runtimeMinutes: number;
        seasons: Set<number>;
      }
    >();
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
      const key = `tv:${ep.series_tmdb_id}`;
      if (!uniqueTitlesMap.has(key)) {
        uniqueTitlesMap.set(key, {
          key,
          tmdbId: ep.series_tmdb_id,
          mediaType: 'tv',
          title: ep.series_title,
        });
      }
      const cur = seriesStatsMap.get(ep.series_tmdb_id);
      if (cur) {
        cur.episodesCount += 1;
        cur.runtimeMinutes += ep.runtime_minutes || 0;
        cur.seasons.add(ep.season_number);
        if (!cur.posterPath && ep.series_poster_path) {
          cur.posterPath = ep.series_poster_path;
        }
      } else {
        seriesStatsMap.set(ep.series_tmdb_id, {
          seriesId: ep.series_tmdb_id,
          title: ep.series_title,
          posterPath: ep.series_poster_path,
          episodesCount: 1,
          runtimeMinutes: ep.runtime_minutes || 0,
          seasons: new Set([ep.season_number]),
        });
      }
    }

    // 12-month breakdown for the selected year (shown in All year view)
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

    const sortedSeries = Array.from(seriesStatsMap.values()).sort(
      (a, b) =>
        b.episodesCount - a.episodesCount ||
        b.runtimeMinutes - a.runtimeMinutes ||
        a.title.localeCompare(b.title)
    );

    const uniqueMovies = new Set(movies.map((m) => m.tmdb_id)).size;
    const uniqueSeries = seriesStatsMap.size;
    const totalActivity = movies.length + eps.length;

    return {
      uniqueMovies,
      uniqueSeries,
      episodesWatched: eps.length,
      totalActivity,
      totalMinutes,
      activeDays: activeDates.size,
      uniqueTitles: Array.from(uniqueTitlesMap.values()),
      sortedSeries,
      mostWatchedSeries: sortedSeries[0] || null,
      months,
    };
  }, [visibleEpisodes, visibleMovies, selectedYear, selectedMonth, currentYm]);

  // Exact availability state: Has activity vs No recorded activity vs Not visible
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
      ? `All year · ${selectedYear}`
      : `${MONTH_NAMES[selectedMonth]} ${selectedYear}`;

  const peakMonthTotal = Math.max(1, ...periodData.months.map((m) => m.total));

  // Clean 4-card overview (Total Activity and Seasons Completed intentionally removed)
  const statItems = [
    {
      label: 'Movies watched',
      value: periodData.uniqueMovies,
      icon: Film,
      accent: '#c8ff2e',
      rim: '#80b300',
      glow: 'rgba(200, 255, 46, 0.42)',
      sub: periodData.uniqueMovies === 1 ? '1 unique film' : `${periodData.uniqueMovies} unique films`,
    },
    {
      label: 'Series watched',
      value: periodData.uniqueSeries,
      icon: Clapperboard,
      accent: '#20e6d2',
      rim: '#009c8d',
      glow: 'rgba(32, 230, 210, 0.42)',
      sub: periodData.uniqueSeries === 1 ? '1 active series' : `${periodData.uniqueSeries} active series`,
    },
    {
      label: 'Episodes watched',
      value: periodData.episodesWatched,
      icon: Tv,
      accent: '#ffd13b',
      rim: '#b98900',
      glow: 'rgba(255, 209, 59, 0.42)',
      sub: 'Logged episodes',
    },
    {
      label: 'Watch time',
      value: formatDurationCompact(periodData.totalMinutes),
      icon: Clock,
      accent: '#ff7a4d',
      rim: '#b83208',
      glow: 'rgba(255, 90, 38, 0.42)',
      sub: `${periodData.activeDays} active ${periodData.activeDays === 1 ? 'day' : 'days'}`,
    },
  ];

  return (
    <section
      ref={reportRef}
      aria-label="Yearly viewing report"
      className="insights-cinema-bg scroll-mt-24 rounded-[28px] sm:rounded-[32px] border-2 border-[#ffd13b]/55 p-4 sm:p-7 space-y-6 min-w-0 w-full overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b-2 border-[#2f4540] pb-5 min-w-0">
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className="shrink-0 w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center"
            style={{
              backgroundColor: 'var(--accent-gold)',
              color: '#0c0f0e',
              boxShadow: '0 3px 0 0 #a37800, 0 0 18px -4px rgba(255, 209, 59, 0.45)',
            }}
          >
            <BarChart3 size={21} strokeWidth={2.6} />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <p className="text-xs font-semibold tracking-[0.01em] text-[#ffd13b]">
                Yearly viewing report
              </p>
              {hiddenCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md border border-[#ff5a26]/50 bg-[#22120e] text-[#ff9a73]">
                  <CalendarOff size={11} />
                  {hiddenCount} hidden from calendar
                </span>
              )}
            </div>
            <h2 className="font-display font-black text-xl sm:text-3xl text-[#f6f2e8] leading-tight break-words">
              {periodLabel}
            </h2>
          </div>
        </div>

        {/* Year (2025-2150) & Month Selectors */}
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
          <div className="relative min-w-0">
            <label htmlFor="yearly-report-year" className="sr-only">
              Select year
            </label>
            <select
              id="yearly-report-year"
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(Number(e.target.value));
                requestScrollToTop();
              }}
              className="input-3d !py-2 !pl-3 !pr-8 !text-xs font-mono-num font-bold appearance-none cursor-pointer w-full sm:w-[116px] [color-scheme:dark]"
            >
              {YEAR_OPTIONS.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
            <ChevronDown
              size={14}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#ffd13b]"
            />
          </div>

          <div className="relative min-w-0">
            <label htmlFor="yearly-report-month" className="sr-only">
              Select month
            </label>
            <select
              id="yearly-report-month"
              value={selectedMonth}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedMonth(val === 'all' ? 'all' : Number(val));
                requestScrollToTop();
              }}
              className="input-3d !py-2 !pl-3 !pr-8 !text-xs font-medium appearance-none cursor-pointer w-full sm:w-[152px] [color-scheme:dark]"
            >
              <option value="all">All year</option>
              {MONTH_NAMES.map((name, idx) => (
                <option key={name} value={idx}>
                  {name}
                </option>
              ))}
            </select>
            <ChevronDown
              size={14}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#20e6d2]"
            />
          </div>
        </div>
      </div>

      {/* Quick return control when viewing a single month */}
      {selectedMonth !== 'all' && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBackToAllYear}
            className="btn-3d btn-3d-surface h-8 px-3 text-xs font-medium"
          >
            <ArrowLeft size={13} />
            Back to all year ({selectedYear})
          </button>
        </div>
      )}

      {/* Report Body with Smooth Transitions */}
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
            <div className="rounded-2xl border-2 border-dashed border-[#465e58] bg-[#0b1211]/90 py-12 px-5 text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl border-2 border-[#354a45] bg-[#111c1b] flex items-center justify-center text-[#ffd13b]">
                <EyeOff size={22} />
              </div>
              <p className="font-display font-black text-2xl sm:text-3xl text-[#f6f2e8] tracking-tight">
                Not visible
              </p>
              <p className="text-xs sm:text-sm text-[#b7c7c0] max-w-md mx-auto leading-relaxed">
                {selectedYear > currentYm.year ||
                (selectedMonth !== 'all' &&
                  compareYm(selectedYear, selectedMonth, currentYm.year, currentYm.month) > 0)
                  ? `Viewing records for ${periodLabel} are unavailable because this period has not occurred yet.`
                  : `No calendar-visible viewing records are available for ${periodLabel}.`}
              </p>
            </div>
          ) : availability === 'no_activity' ? (
            <div className="rounded-2xl border-2 border-[#2f4540] bg-[#0b1211]/90 py-10 px-5 text-center space-y-2.5">
              <div className="mx-auto w-11 h-11 rounded-2xl border-2 border-[#2f4540] bg-[#111c1b] flex items-center justify-center text-[#20e6d2]">
                <CalendarDays size={20} />
              </div>
              <p className="font-display font-bold text-lg text-[#f6f2e8]">
                No recorded activity for {periodLabel}
              </p>
              <p className="text-xs text-[#9fb2aa] max-w-md mx-auto">
                This period falls within your active viewing timeline, with no visible calendar entries logged.
              </p>
            </div>
          ) : (
            <>
              {/* Clean Balanced 4-Card Information Section */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 min-w-0">
                {statItems.map((stat) => {
                  const Icon = stat.icon;
                  return (
                    <div
                      key={stat.label}
                      className="relative min-w-0 w-full overflow-hidden rounded-2xl border-2 bg-[#0b1211]/94 p-4 sm:p-5 flex flex-col justify-between gap-4"
                      style={{
                        borderColor: `${stat.accent}66`,
                        boxShadow: `0 1px 0 rgba(255,255,255,0.08) inset, 0 5px 0 0 #070a09`,
                      }}
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-16 rounded-b-full"
                        style={{ backgroundColor: stat.accent }}
                      />

                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <span className="text-xs font-semibold text-[#dce6e1] leading-snug break-words">
                          {stat.label}
                        </span>
                        <span
                          className="shrink-0 w-8 h-8 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center"
                          style={{
                            backgroundColor: stat.accent,
                            color: '#0c0f0e',
                            boxShadow: `0 2px 0 0 ${stat.rim}`,
                          }}
                        >
                          <Icon size={15} strokeWidth={2.6} />
                        </span>
                      </div>

                      <div className="space-y-1 min-w-0">
                        <p
                          className="font-display font-black text-2xl sm:text-3xl leading-none truncate"
                          style={{
                            color: stat.accent,
                            textShadow: `0 2px 10px rgba(0,0,0,0.9), 0 0 18px ${stat.glow}`,
                          }}
                        >
                          {stat.value}
                        </p>
                        <p className="text-[11px] font-medium text-[#9eb2aa] truncate">
                          {stat.sub}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Lower Dashboard Row: Most watched series + Most watched genres */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
                {/* Most watched series */}
                <div className="min-w-0 w-full overflow-hidden lg:col-span-5 rounded-2xl border-2 border-[#20e6d2]/45 bg-[#0b1414]/94 p-4 sm:p-5 flex flex-col gap-3.5">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <Tv size={16} className="text-[#20e6d2] shrink-0" />
                      <h3 className="font-display font-bold text-sm sm:text-base text-[#f6f2e8] truncate">
                        Most watched series
                      </h3>
                    </div>
                    <span className="text-[11px] font-medium text-[#98aba2] shrink-0">
                      Calendar only
                    </span>
                  </div>

                  {periodData.mostWatchedSeries ? (
                    <div className="flex items-center gap-3.5 min-w-0 rounded-xl border border-[#2a403d] bg-[#0e1a1a] p-3 overflow-hidden">
                      <div className="shrink-0 w-14 sm:w-16 aspect-[2/3] rounded-lg overflow-hidden border-2 border-[#0c0f0e]">
                        <PosterArtwork
                          posterPath={periodData.mostWatchedSeries.posterPath}
                          title={periodData.mostWatchedSeries.title}
                          mediaType="tv"
                          size="w185"
                          className="w-full h-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="font-display font-bold text-sm sm:text-base text-[#f6f2e8] leading-snug break-words line-clamp-2">
                          {periodData.mostWatchedSeries.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 font-mono-num text-[11px]">
                          <span className="px-2 py-0.5 rounded-md border border-[#0c0f0e] bg-[#20e6d2] text-[#0c0f0e] font-bold ink-sharp">
                            {periodData.mostWatchedSeries.episodesCount}{' '}
                            {periodData.mostWatchedSeries.episodesCount === 1
                              ? 'episode'
                              : 'episodes'}
                          </span>
                          <span className="text-[#ffd13b] font-bold">
                            {formatDurationCompact(
                              periodData.mostWatchedSeries.runtimeMinutes
                            )}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#9eb2aa]">
                          {periodData.mostWatchedSeries.seasons.size}{' '}
                          {periodData.mostWatchedSeries.seasons.size === 1
                            ? 'season'
                            : 'seasons'}{' '}
                          watched in period
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[#2f4540] p-6 text-center text-xs text-[#98aba2]">
                      No visible series episodes logged in {periodLabel}.
                    </div>
                  )}

                  {periodData.sortedSeries.length > 1 && (
                    <div className="space-y-1.5 pt-1.5 border-t border-[#243835] min-w-0">
                      {periodData.sortedSeries.slice(1, 4).map((s) => (
                        <div
                          key={s.seriesId}
                          className="flex items-center justify-between gap-2 text-xs min-w-0"
                        >
                          <span className="text-[#d6e2dc] truncate min-w-0">{s.title}</span>
                          <span className="font-mono-num text-[11px] font-bold text-[#20e6d2] shrink-0">
                            {s.episodesCount} ep
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Most watched genres (strictly numerical descending) */}
                <div className="min-w-0 w-full overflow-hidden lg:col-span-7 rounded-2xl border-2 border-[#c8ff2e]/40 bg-[#0b1311]/94 p-4 sm:p-5 flex flex-col gap-3.5">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <Tag size={16} className="text-[#c8ff2e] shrink-0" />
                      <h3 className="font-display font-bold text-sm sm:text-base text-[#f6f2e8] truncate">
                        Most watched genres
                      </h3>
                    </div>
                    <span className="text-[11px] font-medium text-[#98aba2] shrink-0">
                      Highest count first
                    </span>
                  </div>

                  {topGenres.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#2f4540] p-6 text-center text-xs text-[#98aba2]">
                      Genre counts populate automatically from TMDB metadata for visible titles.
                    </div>
                  ) : (
                    <div className="space-y-2.5 min-w-0">
                      {topGenres.map((genre, idx) => {
                        const colors = [
                          'var(--accent-lime)',
                          'var(--accent-aqua)',
                          'var(--accent-gold)',
                          'var(--accent-tangerine)',
                          'var(--accent-coral)',
                          '#4DFF9E',
                        ];
                        const color = colors[idx % colors.length];
                        return (
                          <div key={genre.id} className="space-y-1 min-w-0 w-full">
                            <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                              <span className="font-semibold text-[#f6f2e8] truncate min-w-0">
                                {idx + 1}. {genre.name}
                              </span>
                              <span className="font-mono-num text-[#cdd8d1] font-bold shrink-0">
                                {genre.count}
                              </span>
                            </div>
                            <div className="h-2.5 w-full rounded-full bg-[#131e1d] border border-[#2a3c38] overflow-hidden">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${genre.percent}%` }}
                                transition={{ duration: 0.35, delay: idx * 0.04 }}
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
              </div>

              {/* 12-Month breakdown chart (All year mode) */}
              {selectedMonth === 'all' && (
                <div className="rounded-2xl border-2 border-[#2f4540] bg-[#0b1211]/94 p-4 sm:p-5 space-y-3.5 min-w-0 w-full overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <h3 className="font-display font-bold text-sm sm:text-base text-[#f6f2e8]">
                      Monthly breakdown · {selectedYear}
                    </h3>
                    <div className="flex items-center gap-3 text-[11px] font-medium">
                      <span className="inline-flex items-center gap-1.5 text-[#c8ff2e]">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#c8ff2e]" />
                        Movies
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[#20e6d2]">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#20e6d2]" />
                        Episodes
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 pt-1 items-end min-w-0">
                    {periodData.months.map((m) => (
                      <button
                        key={m.monthIndex}
                        type="button"
                        onClick={() => handleOpenMonth(m.monthIndex)}
                        title={`${m.label} ${selectedYear}: ${m.movies} movies, ${m.episodes} episodes`}
                        className="flex flex-col items-center gap-1.5 group cursor-pointer min-w-0"
                      >
                        <span className="font-mono-num text-[10px] font-bold text-[#ffd13b] h-3.5 leading-none">
                          {m.total > 0 ? m.total : m.isFuture ? '—' : '0'}
                        </span>
                        <div className="w-full h-24 rounded-lg bg-[#121c1b] border border-[#2a3c38] group-hover:border-[#ffd13b] transition-colors flex flex-col justify-end overflow-hidden p-[2px]">
                          {m.episodes > 0 && (
                            <div
                              className="w-full rounded-t-sm"
                              style={{
                                height: `${(m.episodes / peakMonthTotal) * 100}%`,
                                backgroundColor: 'var(--accent-aqua)',
                              }}
                            />
                          )}
                          {m.movies > 0 && (
                            <div
                              className="w-full rounded-b-sm"
                              style={{
                                height: `${(m.movies / peakMonthTotal) * 100}%`,
                                backgroundColor: 'var(--accent-lime)',
                              }}
                            />
                          )}
                        </div>
                        <span className="text-[10.5px] font-medium text-[#a9bbb3] group-hover:text-[#f6f2e8] transition-colors">
                          {m.shortLabel}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
};
