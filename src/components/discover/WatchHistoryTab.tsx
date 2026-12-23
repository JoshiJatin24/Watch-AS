import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  BarChart3,
  Clapperboard,
  Clock,
  Film,
  Sparkles,
  Tv,
  Users,
} from 'lucide-react';
import { usePlaylists } from '../../context/PlaylistContext';
import { useTracker } from '../../context/TrackerContext';
import { computeLifetimeWatchStats, useWatchedMetadata } from '../../lib/watchedLibrary';
import { buildTasteProfile } from '../../lib/recommendationEngine';
import { rankGenresByCount } from '../../lib/genreRanking';
import { toTitleCase } from '../../lib/format';
import { MONTH_NAMES, MONTH_SHORT } from '../../lib/dateTz';

function formatWatchtime(totalMinutes: number): string {
  if (totalMinutes <= 0) return '0m';
  const totalHrs = Math.floor(totalMinutes / 60);
  const mins = Math.round(totalMinutes % 60);
  if (totalHrs >= 48) {
    const days = Math.floor(totalHrs / 24);
    const remHrs = totalHrs % 24;
    return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
  }
  if (totalHrs > 0) {
    return mins > 0 ? `${totalHrs}h ${mins}m` : `${totalHrs}h`;
  }
  return `${mins}m`;
}

export const WatchHistoryTab: React.FC = () => {
  const { playlists, loading } = usePlaylists();
  const { episodes, mediaLogs } = useTracker();

  // Single source of truth: automatically aggregated from watched items across ALL playlists
  const stats = useMemo(() => computeLifetimeWatchStats(playlists), [playlists]);
  const { metadataMap, metadataLoading } = useWatchedMetadata(stats.watchedTitles);

  const tasteProfile = useMemo(
    () => buildTasteProfile(stats.watchedTitles, metadataMap),
    [stats.watchedTitles, metadataMap]
  );

  // Release decades derived strictly from watched playlist items
  const decadeBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    let covered = 0;
    for (const w of stats.watchedTitles) {
      const m = w.release_date?.match(/^(\d{4})/);
      if (!m) continue;
      const y = Number(m[1]);
      if (y < 1880 || y > 2100) continue;
      const dec = `${Math.floor(y / 10) * 10}s`;
      counts.set(dec, (counts.get(dec) || 0) + 1);
      covered += 1;
    }
    const maxVal = Math.max(1, ...Array.from(counts.values()));
    return {
      covered,
      rows: Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 6)
        .map(([label, count]) => ({
          label,
          count,
          percent: Math.round((count / maxVal) * 100),
        })),
    };
  }, [stats.watchedTitles]);

  // Top Watched Genres: sorted strictly by actual numerical count descending
  // (NEVER by damped recommendation weights). Includes hidden-from-calendar items because this is Watch History!
  const topGenres = useMemo(() => {
    const entries = Array.from(tasteProfile.rawGenreCounts.entries()).map(([id, count]) => ({
      id,
      name: tasteProfile.genreNames.get(id) || 'Unknown',
      count,
    }));
    return rankGenresByCount(entries, 6);
  }, [tasteProfile]);

  const topDirectors = useMemo(() => {
    return tasteProfile.topDirectors.slice(0, 5).map((d) => ({
      name: d.name,
      titles: tasteProfile.directorToTitles.get(d.id) || [],
    }));
  }, [tasteProfile]);

  const topCast = useMemo(() => {
    return Array.from(tasteProfile.castWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id]) => ({
        name: tasteProfile.castNames.get(id) || '',
        titles: tasteProfile.castToTitles.get(id) || [],
      }))
      .filter((c) => c.name && c.titles.length >= 1);
  }, [tasteProfile]);

  const movieSharePct =
    stats.totalTitlesWatched > 0
      ? Math.round((stats.moviesWatched / stats.totalTitlesWatched) * 100)
      : 0;
  const seriesSharePct =
    stats.totalTitlesWatched > 0
      ? Math.round((stats.seriesCompleted / stats.totalTitlesWatched) * 100)
      : 0;

  // Episode tracking & calendar-independent analytics (NEVER excludes items marked "Do Not Add to Calendar")
  const episodeAnalytics = useMemo(() => {
    const watchedEps = episodes.filter((e) => e.watched);
    const trackedSeriesIds = new Set<number>();
    const seriesMap = new Map<
      number,
      { title: string; count: number; minutes: number }
    >();
    let totalEpisodeMinutes = 0;

    for (const ep of watchedEps) {
      trackedSeriesIds.add(ep.series_tmdb_id);
      totalEpisodeMinutes += ep.runtime_minutes || 0;
      const cur = seriesMap.get(ep.series_tmdb_id) || {
        title: ep.series_title,
        count: 0,
        minutes: 0,
      };
      cur.count += 1;
      cur.minutes += ep.runtime_minutes || 0;
      seriesMap.set(ep.series_tmdb_id, cur);
    }

    const mostWatchedSeries =
      Array.from(seriesMap.values()).sort(
        (a, b) => b.count - a.count || b.minutes - a.minutes
      )[0] || null;

    // Monthly viewing activity computed strictly from REAL dated records (movies + episodes, including calendar-excluded!)
    const monthBuckets = new Map<
      string,
      { key: string; label: string; shortLabel: string; movies: number; episodes: number; total: number }
    >();
    for (const ep of watchedEps) {
      if (!ep.watched_on) continue;
      const [yStr, mStr] = ep.watched_on.slice(0, 10).split('-');
      const mIdx = Number(mStr) - 1;
      if (!yStr || mIdx < 0 || mIdx > 11) continue;
      const key = `${yStr}-${mStr}`;
      const b = monthBuckets.get(key) || {
        key,
        label: `${MONTH_NAMES[mIdx]} ${yStr}`,
        shortLabel: `${MONTH_SHORT[mIdx]} '${yStr.slice(2)}`,
        movies: 0,
        episodes: 0,
        total: 0,
      };
      b.episodes += 1;
      b.total += 1;
      monthBuckets.set(key, b);
    }
    for (const log of mediaLogs) {
      if (!log.watched_on || log.media_type !== 'movie') continue;
      if (!stats.watchedKeys.has(`movie:${log.tmdb_id}`)) continue;
      const [yStr, mStr] = log.watched_on.slice(0, 10).split('-');
      const mIdx = Number(mStr) - 1;
      if (!yStr || mIdx < 0 || mIdx > 11) continue;
      const key = `${yStr}-${mStr}`;
      const b = monthBuckets.get(key) || {
        key,
        label: `${MONTH_NAMES[mIdx]} ${yStr}`,
        shortLabel: `${MONTH_SHORT[mIdx]} '${yStr.slice(2)}`,
        movies: 0,
        episodes: 0,
        total: 0,
      };
      b.movies += 1;
      b.total += 1;
      monthBuckets.set(key, b);
    }

    const monthlySeries = Array.from(monthBuckets.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .slice(-8);

    return {
      totalEpisodesWatched: watchedEps.length,
      totalEpisodeMinutes,
      trackedSeriesIds,
      mostWatchedSeries,
      monthlySeries,
    };
  }, [episodes, mediaLogs, stats.watchedKeys]);

  // Calculate dynamic Total Watchtime strictly from unique watched titles + tracked episodes (ZERO double-counting!)
  const watchtimeInfo = useMemo(() => {
    let totalMinutes = episodeAnalytics.totalEpisodeMinutes;
    let timedCount = episodeAnalytics.totalEpisodesWatched > 0 ? 1 : 0;
    let includesSeriesEstimate = false;

    for (const w of stats.watchedTitles) {
      // NEVER double-count a series's total estimate if individual episodes are already tracked!
      if (
        w.media_type === 'tv' &&
        episodeAnalytics.trackedSeriesIds.has(w.tmdb_id)
      ) {
        continue;
      }

      const meta = metadataMap[w.key];
      if (!meta) continue;

      if (w.media_type === 'movie') {
        if (meta.runtime && meta.runtime > 0) {
          totalMinutes += meta.runtime;
          timedCount += 1;
        }
      } else {
        const epCount = meta.number_of_episodes;
        const epTimes = (meta.episode_run_time || []).filter((t) => t > 0);
        if (epCount && epCount > 0 && epTimes.length > 0) {
          const avgEp = epTimes.reduce((s, n) => s + n, 0) / epTimes.length;
          totalMinutes += Math.round(avgEp * epCount);
          timedCount += 1;
          includesSeriesEstimate = true;
        }
      }
    }

    return {
      totalMinutes,
      timedCount,
      includesSeriesEstimate,
    };
  }, [stats.watchedTitles, metadataMap, episodeAnalytics]);

  const watchtimeDisplay =
    watchtimeInfo.totalMinutes > 0
      ? formatWatchtime(watchtimeInfo.totalMinutes)
      : metadataLoading && stats.watchedTitles.length > 0
        ? '…'
        : '0m';

  const watchtimeCaption =
    watchtimeInfo.totalMinutes === 0 && stats.watchedTitles.length === 0
      ? 'No Watched Titles Yet'
      : episodeAnalytics.totalEpisodesWatched > 0 && watchtimeInfo.includesSeriesEstimate
        ? 'Episodes + Series Est.'
        : episodeAnalytics.totalEpisodesWatched > 0
          ? 'Exact Movies & Episodes'
          : watchtimeInfo.includesSeriesEstimate
            ? 'Est. From TMDB Runtimes'
            : 'Exact TMDB Runtimes';

  // Cohesive elevated 3D statistic cards sharing the cinematic /bg-inside.jpg backdrop with distinct subtle accents
  const statCards = [
    {
      label: 'Total Movies Watched',
      value: loading && stats.totalWatched === 0 ? '…' : stats.moviesWatched,
      subtitle: 'Unique Films Completed',
      icon: Film,
      accent: '#c8ff2e',
      rim: '#80b300',
      glow: 'rgba(200, 255, 46, 0.48)',
    },
    {
      label: 'Total Episodes Watched',
      value: episodeAnalytics.totalEpisodesWatched,
      subtitle: 'Tracked Across All Series',
      icon: Tv,
      accent: '#20e6d2',
      rim: '#009c8d',
      glow: 'rgba(32, 230, 210, 0.46)',
    },
    {
      label: 'Total Series Completed',
      value: loading && stats.totalWatched === 0 ? '…' : stats.seriesCompleted,
      subtitle: 'Unique Series Completed',
      icon: Clapperboard,
      accent: '#ffd13b',
      rim: '#b98900',
      glow: 'rgba(255, 209, 59, 0.48)',
    },
    {
      label: 'Total Watch Time',
      value: watchtimeDisplay,
      subtitle: watchtimeCaption,
      icon: Clock,
      accent: '#ff7a4d',
      rim: '#b83208',
      glow: 'rgba(255, 90, 38, 0.48)',
    },
  ];

  // Donut stroke values
  const donutRadius = 46;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const movieDash = (movieSharePct / 100) * donutCircumference;

  return (
    <div className="space-y-8">
      {/* ============================================================
          4 ELEVATED LIFETIME STATISTIC WINDOWS
          ============================================================ */}
      <section aria-label="Lifetime Watch Statistics" className="grid gap-4 sm:gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.26, delay: idx * 0.05 }}
              whileHover={{ y: -5, scale: 1.015 }}
              className="stat-window-unified group relative overflow-hidden rounded-[26px] p-5 sm:p-6 flex flex-col justify-between gap-5 min-h-[164px]"
              style={{
                borderColor: card.accent,
                boxShadow: `0 1px 0 rgba(255,255,255,0.16) inset, 0 7px 0 0 #070a09, 0 24px 46px -14px rgba(0,0,0,0.9), 0 0 32px -12px ${card.glow}`,
              }}
            >
              {/* Slim luminous top accent bar */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-20 rounded-b-full transition-all duration-200 group-hover:w-32"
                style={{
                  backgroundColor: card.accent,
                  boxShadow: `0 0 14px ${card.glow}`,
                }}
              />

              {/* Subtle colored corner aura */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-10 -right-10 w-32 h-32 rounded-full opacity-35 blur-2xl"
                style={{ backgroundColor: card.accent }}
              />

              <div className="relative z-10 flex items-start justify-between gap-3">
                <span className="font-mono-num text-[11px] font-bold tracking-[0.06em] text-[#eef4f0] leading-snug">
                  {card.label}
                </span>
                <span
                  className="shrink-0 w-10 h-10 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center transition-transform duration-200 group-hover:rotate-6"
                  style={{
                    backgroundColor: card.accent,
                    color: '#0c0f0e',
                    boxShadow: `0 3px 0 0 ${card.rim}, 0 0 18px -4px ${card.glow}`,
                  }}
                >
                  <Icon size={18} strokeWidth={2.7} />
                </span>
              </div>

              <div className="relative z-10 space-y-1.5">
                <p
                  className="font-display font-black text-4xl sm:text-[2.7rem] leading-none tracking-[-0.04em]"
                  style={{
                    color: card.accent,
                    textShadow: `0 3px 12px rgba(0,0,0,0.95), 0 0 26px ${card.glow}`,
                  }}
                >
                  {card.value}
                </p>
                <p className="font-mono-num text-[10px] font-semibold tracking-[0.06em] text-[#c7d5cf]">
                  {card.subtitle}
                </p>
              </div>
            </motion.div>
          );
        })}
      </section>

      {/* ============================================================
          MOST WATCHED SERIES (Full-width safe on mobile) &
          MONTHLY VIEWING ACTIVITY (Desktop only; removed on mobile)
          NOTE: Most Active Watching Month has been completely removed.
          ============================================================ */}
      {(episodeAnalytics.mostWatchedSeries || episodeAnalytics.monthlySeries.length > 0) && (
        <section
          aria-label="Viewing Activity Analytics"
          className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6 min-w-0"
        >
          <div
            className={`min-w-0 w-full overflow-hidden insights-cinema-bg rounded-[26px] sm:rounded-[30px] p-5 sm:p-6 flex flex-col justify-center ${
              episodeAnalytics.monthlySeries.length > 0 ? 'md:col-span-5' : 'md:col-span-12'
            }`}
          >
            <div className="min-w-0 w-full rounded-2xl border-2 border-[#20e6d2]/50 bg-[#0b1515]/90 p-4 sm:p-5 flex flex-col items-center text-center justify-center gap-3 overflow-hidden">
              <div
                className="shrink-0 w-11 h-11 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center"
                style={{ backgroundColor: 'var(--accent-aqua)', color: '#0c0f0e' }}
              >
                <Tv size={19} strokeWidth={2.6} />
              </div>
              <div className="min-w-0 w-full space-y-1">
                <p className="font-mono-num text-[10px] font-bold tracking-[0.12em] uppercase text-[#20e6d2]">
                  Most Watched Series
                </p>
                <p className="font-display font-bold text-sm sm:text-base text-[#f6f2e8] leading-snug break-words line-clamp-2">
                  {episodeAnalytics.mostWatchedSeries
                    ? episodeAnalytics.mostWatchedSeries.title
                    : 'Track Episodes To Unlock'}
                </p>
                {episodeAnalytics.mostWatchedSeries && (
                  <p className="font-mono-num text-xs font-bold text-[#ffd13b]">
                    {episodeAnalytics.mostWatchedSeries.count}{' '}
                    {episodeAnalytics.mostWatchedSeries.count === 1 ? 'Episode' : 'Episodes'} ·{' '}
                    {formatWatchtime(episodeAnalytics.mostWatchedSeries.minutes)}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Monthly Viewing Activity: Hidden on mobile (< md), balanced on desktop */}
          {episodeAnalytics.monthlySeries.length > 0 && (
            <div className="hidden md:flex min-w-0 w-full overflow-hidden md:col-span-7 insights-cinema-bg rounded-[30px] p-5 sm:p-6 flex-col justify-center space-y-4 text-center">
              <div className="flex flex-col items-center justify-center gap-1">
                <div className="flex items-center justify-center gap-2">
                  <BarChart3 size={18} className="text-[#c8ff2e]" />
                  <h3 className="font-display font-black text-lg text-[#f6f2e8]">
                    Monthly Viewing Activity
                  </h3>
                </div>
                <span className="font-mono-num text-[10px] text-[#cdd8d1]">
                  Movies &amp; Episodes (All History)
                </span>
              </div>

              <div className="h-36 flex items-end justify-around gap-2.5 pt-4 min-w-0">
                {(() => {
                  const maxTotal = Math.max(
                    1,
                    ...episodeAnalytics.monthlySeries.map((m) => m.total)
                  );
                  return episodeAnalytics.monthlySeries.map((m) => (
                    <div
                      key={m.key}
                      className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1.5"
                      title={`${m.label}: ${m.movies} Movies, ${m.episodes} Episodes`}
                    >
                      <span className="font-mono-num text-[10px] font-bold text-[#ffd13b]">
                        {m.total}
                      </span>
                      <div className="w-full max-w-[36px] flex-1 flex flex-col justify-end rounded-lg bg-[#121c1b] border border-[#2a3c38] overflow-hidden p-[2px]">
                        {m.episodes > 0 && (
                          <div
                            className="w-full rounded-t-sm"
                            style={{
                              height: `${(m.episodes / maxTotal) * 100}%`,
                              backgroundColor: 'var(--accent-aqua)',
                            }}
                          />
                        )}
                        {m.movies > 0 && (
                          <div
                            className="w-full rounded-b-sm"
                            style={{
                              height: `${(m.movies / maxTotal) * 100}%`,
                              backgroundColor: 'var(--accent-lime)',
                            }}
                          />
                        )}
                      </div>
                      <span className="font-mono-num text-[9px] text-[#a9bbb3] whitespace-nowrap">
                        {m.shortLabel}
                      </span>
                    </div>
                  ));
                })()}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ============================================================
          EMPTY PROMPT IF NO WATCHED TITLES YET
          ============================================================ */}
      {!loading && stats.totalTitlesWatched === 0 && (
        <section className="starting-title-stage-bg rounded-[30px] border-2 border-[#ffd13b]/55 p-10 sm:p-14 text-center space-y-4">
          <h3 className="font-display font-black text-2xl sm:text-3xl text-[#f6f2e8] headline-extrude">
            Mark Titles Watched In Your Playlists
          </h3>
          <p className="text-sm text-[#e0e8e3] max-w-lg mx-auto leading-relaxed">
            Your Playlists Automatically Power All Statistics And Personalize Your Movie
            &amp; Series Suggestor — No Duplicate Logging Required.
          </p>
          <div className="pt-2">
            <Link
              to="/playlists"
              className="btn-3d btn-3d-lime px-6 py-3 text-xs tracking-wider"
            >
              Open Playlists
            </Link>
          </div>
        </section>
      )}

      {/* ============================================================
          OVERALL LIFETIME TASTE & INSIGHTS (NO MONTHLY / YEARLY / CALENDAR)
          ============================================================ */}
      {stats.totalTitlesWatched > 0 && (
        <section aria-label="Overall Watching Insights" className="grid lg:grid-cols-12 gap-6 min-w-0">
          {/* Distribution & Favourite Genres */}
          <div className="min-w-0 lg:col-span-5 insights-cinema-bg rounded-[30px] p-5 sm:p-7 space-y-6 overflow-hidden">
            <div>
              <p className="font-mono-num text-[10px] font-bold tracking-[0.12em] text-[#ffd13b]">
                Lifetime Distribution
              </p>
              <h3 className="mt-0.5 font-display font-black text-xl text-[#f6f2e8]">
                Movies Vs Series
              </h3>
            </div>

            <div className="rounded-2xl border-2 border-[#354a45] bg-[#0b1211]/88 p-5 flex items-center gap-6">
              <div className="relative shrink-0 w-28 h-28 flex items-center justify-center">
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                  <circle
                    cx="60"
                    cy="60"
                    r={donutRadius}
                    fill="none"
                    stroke="#1f2e2b"
                    strokeWidth="14"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r={donutRadius}
                    fill="none"
                    stroke="var(--accent-aqua)"
                    strokeWidth="14"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r={donutRadius}
                    fill="none"
                    stroke="var(--accent-lime)"
                    strokeWidth="14"
                    strokeDasharray={`${movieDash} ${donutCircumference}`}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-display font-black text-xl text-[#f6f2e8] leading-none">
                    {stats.totalTitlesWatched}
                  </span>
                  <span className="font-mono-num text-[9px] tracking-wider text-[#98aba2]">
                    Unique
                  </span>
                </div>
              </div>

              <div className="space-y-3 flex-1 min-w-0 font-mono-num text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[#c8ff2e]">
                    <Film size={13} />
                    Movies
                  </span>
                  <strong className="text-[#f6f2e8]">
                    {stats.moviesWatched} ({movieSharePct}%)
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[#20e6d2]">
                    <Tv size={13} />
                    Series
                  </span>
                  <strong className="text-[#f6f2e8]">
                    {stats.seriesCompleted} ({seriesSharePct}%)
                  </strong>
                </div>
              </div>
            </div>

            {/* Top Themes / Keywords */}
            <div className="space-y-3 pt-2 border-t border-[#354a45]">
              <div className="flex items-center gap-2 font-mono-num text-[11px] font-bold tracking-[0.08em] text-[#ffd13b]">
                <Sparkles size={13} />
                Recurring Themes
              </div>
              {tasteProfile.topKeywords.length === 0 ? (
                <p className="text-xs text-[#a9bbb3]">
                  {metadataLoading
                    ? 'Loading TMDB Theme Keywords...'
                    : 'Theme Keywords Will Appear As TMDB Metadata Loads.'}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {tasteProfile.topKeywords.slice(0, 8).map((kw) => (
                    <span
                      key={kw.id}
                      className="font-mono-num text-[11px] font-bold px-2.5 py-1 rounded-lg border border-[#ffd13b]/45 bg-[#12150e]/90 text-[#ffe68a]"
                    >
                      {toTitleCase(kw.name)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Genres & Decades */}
          <div className="min-w-0 lg:col-span-7 insights-cinema-bg rounded-[30px] p-5 sm:p-7 space-y-6 overflow-hidden">
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display font-black text-xl text-[#f6f2e8]">
                  Top Watched Genres
                </h3>
                <span className="font-mono-num text-[10px] text-[#a9bbb3]">
                  Unique Titles Across All Playlists
                </span>
              </div>

              {topGenres.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#4d6760] p-4 text-xs text-[#a9bbb3]">
                  {metadataLoading
                    ? 'Fetching TMDB Genre Metadata...'
                    : 'Genre Insights Populate Automatically From Your Watched Titles.'}
                </p>
              ) : (
                <div className="space-y-2.5">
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
                      <div key={genre.id} className="space-y-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-xs font-mono-num min-w-0">
                          <span className="font-bold text-[#f6f2e8] truncate min-w-0">
                            {idx + 1}. {genre.name}
                          </span>
                          <span className="text-[#cdd8d1] font-bold shrink-0">{genre.count}</span>
                        </div>
                        <div className="h-3 rounded-full bg-[#0d1514] border border-[#2f423d] overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${genre.percent}%` }}
                            transition={{ duration: 0.45, delay: idx * 0.04 }}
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

            {/* Favourite Release Decades */}
            <div className="space-y-3.5 pt-2 border-t border-[#354a45]">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="font-display font-black text-lg text-[#f6f2e8]">
                  Favourite Release Decades
                </h4>
                <span className="font-mono-num text-[10px] text-[#a9bbb3]">
                  {decadeBreakdown.covered}/{stats.totalTitlesWatched} With Release Dates
                </span>
              </div>

              {decadeBreakdown.rows.length === 0 ? (
                <p className="text-xs text-[#a9bbb3]">
                  No Release Dates Available Yet For Watched Titles.
                </p>
              ) : (
                <div className="grid sm:grid-cols-2 gap-3">
                  {decadeBreakdown.rows.map((dec, idx) => (
                    <div
                      key={dec.label}
                      className="rounded-xl border-2 border-[#354a45] bg-[#0b1211]/88 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between font-mono-num text-xs">
                        <span
                          className="font-bold"
                          style={{ color: idx === 0 ? '#ffd13b' : '#f6f2e8' }}
                        >
                          {dec.label}
                          {idx === 0 ? ' (Top)' : ''}
                        </span>
                        <span className="text-[#cdd8d1]">{dec.count}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#131e1d] overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${dec.percent}%` }}
                          transition={{ duration: 0.4 }}
                          className="h-full rounded-full"
                          style={{
                            backgroundColor:
                              idx === 0 ? 'var(--accent-gold)' : 'var(--accent-aqua)',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Favourite Directors / Creators & Recurring Cast */}
          {(topDirectors.length > 0 || topCast.length > 0) && (
            <div className="lg:col-span-12 grid md:grid-cols-2 gap-6">
              <div className="insights-cinema-bg rounded-[28px] p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <Clapperboard size={18} className="text-[#c8ff2e]" />
                  <h4 className="font-display font-black text-lg text-[#f6f2e8]">
                    Directors &amp; Creators
                  </h4>
                </div>
                {topDirectors.length === 0 ? (
                  <p className="text-xs text-[#a9bbb3]">
                    Loading Creator Credits From TMDB...
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {topDirectors.map((person) => (
                      <div
                        key={person.name}
                        className="rounded-xl border border-[#354a45] bg-[#0b1211]/86 px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-display font-bold text-xs text-[#f6f2e8] truncate">
                            {person.name}
                          </p>
                          <p className="text-[11px] text-[#a9bbb3] truncate">
                            {person.titles.slice(0, 3).join(', ')}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono-num text-[11px] font-bold text-[#c8ff2e]">
                          {person.titles.length}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="insights-cinema-bg rounded-[28px] p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <Users size={18} className="text-[#20e6d2]" />
                  <h4 className="font-display font-black text-lg text-[#f6f2e8]">
                    Frequently Watched Cast
                  </h4>
                </div>
                {topCast.length === 0 ? (
                  <p className="text-xs text-[#a9bbb3]">
                    Loading Cast Credits From TMDB...
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {topCast.map((actor) => (
                      <div
                        key={actor.name}
                        className="rounded-xl border border-[#354a45] bg-[#0b1211]/86 px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-display font-bold text-xs text-[#f6f2e8] truncate">
                            {actor.name}
                          </p>
                          <p className="text-[11px] text-[#a9bbb3] truncate">
                            {actor.titles.slice(0, 3).join(', ')}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono-num text-[11px] font-bold text-[#20e6d2]">
                          {actor.titles.length}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
