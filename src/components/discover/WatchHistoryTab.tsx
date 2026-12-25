import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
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
import { formatCalendarDate, formatEpisodeCode } from '../../lib/dateTz';
import { getStillUrl } from '../../lib/tmdb';
import { PosterArtwork } from '../PosterArtwork';
import type { WatchedUniqueTitle } from '../../types';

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
  const {
    playlists,
    loading: playlistsLoading,
    hydrated: playlistsHydrated,
    error: playlistsError,
  } = usePlaylists();
  const {
    episodes,
    mediaLogs,
    manualEntries,
    loading: trackerLoading,
    hydrated: trackerHydrated,
    error: trackerError,
  } = useTracker();
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(60);

  const isTitlesLoading = !playlistsHydrated || playlistsLoading;
  const isEpisodesLoading =
    !playlistsHydrated || !trackerHydrated || playlistsLoading || trackerLoading;

  // Single source of truth: playlist watched titles merged cleanly with manually added movies
  // (deduplicated strictly by `${media_type}:${tmdb_id}` without modifying any playlist state).
  const basePlaylistStats = useMemo(() => computeLifetimeWatchStats(playlists), [playlists]);
  const stats = useMemo(() => {
    const manualMovies = manualEntries.filter((m) => m.media_type === 'movie');
    if (manualMovies.length === 0) return basePlaylistStats;

    const watchedTitles: WatchedUniqueTitle[] = [...basePlaylistStats.watchedTitles];
    const watchedKeys = new Set<string>(basePlaylistStats.watchedKeys);
    let moviesWatched = basePlaylistStats.moviesWatched;

    for (const m of manualMovies) {
      const key = `movie:${m.tmdb_id}`;
      if (watchedKeys.has(key)) continue;
      watchedKeys.add(key);
      moviesWatched += 1;
      watchedTitles.push({
        key,
        tmdb_id: m.tmdb_id,
        media_type: 'movie',
        title: m.title,
        poster_path: m.poster_path,
        release_date: m.release_date,
        playlistNames: ['Manual Watch'],
      });
    }

    const totalUnique = moviesWatched + basePlaylistStats.seriesCompleted;
    return {
      moviesWatched,
      seriesCompleted: basePlaylistStats.seriesCompleted,
      totalTitlesWatched: totalUnique,
      totalWatched: totalUnique,
      watchedTitles,
      watchedKeys,
    };
  }, [basePlaylistStats, manualEntries]);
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

  // Active TV series IDs currently present in at least one playlist (prevents orphaned
  // episode_progress rows from deleted/removed series from inflating episode totals).
  const playlistSeriesIds = useMemo(() => {
    const ids = new Set<number>();
    for (const pl of playlists) {
      for (const item of pl.items) {
        if (item.media_type === 'tv') ids.add(item.tmdb_id);
      }
    }
    return ids;
  }, [playlists]);

  // Episode tracking & calendar-independent analytics (NEVER excludes items marked "Do Not Add to Calendar")
  // Combines watched episodes from active playlist series AND manually logged episodes.
  const episodeAnalytics = useMemo(() => {
    const playlistEps = episodes.filter(
      (e) => e.watched && playlistSeriesIds.has(e.series_tmdb_id)
    );
    const manualEps = manualEntries.filter(
      (m) => m.media_type === 'tv' && m.season_number !== null && m.episode_number !== null
    );
    const trackedSeriesIds = new Set<number>();
    const seriesMap = new Map<
      number,
      { title: string; count: number; minutes: number }
    >();
    let totalEpisodeMinutes = 0;

    for (const ep of playlistEps) {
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

    for (const m of manualEps) {
      trackedSeriesIds.add(m.tmdb_id);
      totalEpisodeMinutes += m.runtime_minutes || 0;
      const cur = seriesMap.get(m.tmdb_id) || {
        title: m.title,
        count: 0,
        minutes: 0,
      };
      cur.count += 1;
      cur.minutes += m.runtime_minutes || 0;
      seriesMap.set(m.tmdb_id, cur);
    }

    const mostWatchedSeries =
      Array.from(seriesMap.values()).sort(
        (a, b) => b.count - a.count || b.minutes - a.minutes
      )[0] || null;

    return {
      totalEpisodesWatched: playlistEps.length + manualEps.length,
      totalEpisodeMinutes,
      trackedSeriesIds,
      mostWatchedSeries,
    };
  }, [episodes, manualEntries, playlistSeriesIds]);

  // Combined chronological Watch History entries (playlist-generated + manual entries,
  // ALWAYS including hidden-from-calendar records since Hide From Calendar never affects History).
  const historyLogItems = useMemo(() => {
    const items: Array<{
      id: string;
      source: 'playlist' | 'manual';
      kind: 'movie' | 'episode';
      title: string;
      subtitle: string;
      date: string;
      posterPath: string | null;
      stillPath: string | null;
      runtimeMinutes: number | null;
      hiddenFromCalendar: boolean;
    }> = [];

    for (const log of mediaLogs) {
      if (log.media_type !== 'movie' || !log.watched_on) continue;
      if (!basePlaylistStats.watchedKeys.has(`movie:${log.tmdb_id}`)) continue;
      items.push({
        id: `pl-mv:${log.id}`,
        source: 'playlist',
        kind: 'movie',
        title: log.title,
        subtitle: 'Movie',
        date: log.watched_on.slice(0, 10),
        posterPath: log.poster_path,
        stillPath: null,
        runtimeMinutes: log.runtime_minutes,
        hiddenFromCalendar: log.exclude_from_calendar,
      });
    }

    for (const ep of episodes) {
      if (!ep.watched || !ep.watched_on || !playlistSeriesIds.has(ep.series_tmdb_id)) continue;
      const code = formatEpisodeCode(ep.season_number, ep.episode_number);
      items.push({
        id: `pl-ep:${ep.id}`,
        source: 'playlist',
        kind: 'episode',
        title: ep.series_title,
        subtitle: `${code} – ${ep.episode_name || `Episode ${ep.episode_number}`}`,
        date: ep.watched_on.slice(0, 10),
        posterPath: ep.series_poster_path,
        stillPath: ep.still_path,
        runtimeMinutes: ep.runtime_minutes,
        hiddenFromCalendar: ep.exclude_from_calendar,
      });
    }

    for (const m of manualEntries) {
      if (!m.watched_on) continue;
      const isEp = m.media_type === 'tv' && m.season_number !== null && m.episode_number !== null;
      items.push({
        id: `manual:${m.id}`,
        source: 'manual',
        kind: isEp ? 'episode' : 'movie',
        title: m.title,
        subtitle: isEp
          ? `${formatEpisodeCode(m.season_number!, m.episode_number!)} – ${m.episode_name || `Episode ${m.episode_number}`}`
          : 'Movie',
        date: m.watched_on.slice(0, 10),
        posterPath: m.poster_path,
        stillPath: isEp ? m.still_path : null,
        runtimeMinutes: m.runtime_minutes,
        hiddenFromCalendar: m.exclude_from_calendar,
      });
    }

    return items.sort((a, b) => b.date.localeCompare(a.date));
  }, [mediaLogs, episodes, manualEntries, basePlaylistStats.watchedKeys, playlistSeriesIds]);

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
      : (isEpisodesLoading || isTitlesLoading || metadataLoading)
        ? '…'
        : (trackerError || playlistsError)
          ? '—'
          : '0m';

  const watchtimeCaption =
    isEpisodesLoading || isTitlesLoading
      ? 'Syncing Watch Progress'
      : watchtimeInfo.totalMinutes === 0 && (trackerError || playlistsError)
        ? 'Unable To Load Watch Time'
        : watchtimeInfo.totalMinutes === 0 && stats.watchedTitles.length === 0
          ? 'No Watched Titles Yet'
          : episodeAnalytics.totalEpisodesWatched > 0 && watchtimeInfo.includesSeriesEstimate
            ? 'Episodes + Series Est.'
            : episodeAnalytics.totalEpisodesWatched > 0
              ? 'Exact Movies & Episodes'
              : watchtimeInfo.includesSeriesEstimate
                ? 'Est. From TMDB Runtimes'
                : 'Exact TMDB Runtimes';

  const episodesDisplay =
    episodeAnalytics.totalEpisodesWatched > 0
      ? episodeAnalytics.totalEpisodesWatched
      : isEpisodesLoading
        ? '…'
        : (trackerError || playlistsError)
          ? '—'
          : 0;

  const episodesCaption =
    episodeAnalytics.totalEpisodesWatched > 0
      ? 'Tracked Across All Series'
      : isEpisodesLoading
        ? 'Loading Watch Progress'
        : (trackerError || playlistsError)
          ? 'Unable To Load Count'
          : 'Tracked Across All Series';

  // Cohesive elevated 3D statistic cards sharing the cinematic /bg-inside.jpg backdrop with distinct subtle accents
  const statCards = [
    {
      label: 'Total Movies Watched',
      value:
        stats.moviesWatched > 0
          ? stats.moviesWatched
          : isTitlesLoading
            ? '…'
            : playlistsError
              ? '—'
              : stats.moviesWatched,
      subtitle: isTitlesLoading && stats.moviesWatched === 0 ? 'Loading Playlists' : 'Unique Films Completed',
      icon: Film,
      accent: '#c8ff2e',
      rim: '#80b300',
      glow: 'rgba(200, 255, 46, 0.48)',
    },
    {
      label: 'Total Episodes Watched',
      value: episodesDisplay,
      subtitle: episodesCaption,
      icon: Tv,
      accent: '#20e6d2',
      rim: '#009c8d',
      glow: 'rgba(32, 230, 210, 0.46)',
    },
    {
      label: 'Total Series Completed',
      value:
        stats.seriesCompleted > 0
          ? stats.seriesCompleted
          : isTitlesLoading
            ? '…'
            : playlistsError
              ? '—'
              : stats.seriesCompleted,
      subtitle: isTitlesLoading && stats.seriesCompleted === 0 ? 'Loading Playlists' : 'Unique Series Completed',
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
      <section aria-label="Lifetime Watch Statistics" className="grid grid-cols-1 gap-4 sm:gap-5 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
        {statCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.26, delay: idx * 0.05 }}
              whileHover={{ y: -5, scale: 1.015 }}
              className="stat-window-unified group relative min-w-0 w-full overflow-hidden rounded-[26px] p-5 sm:p-6 flex flex-col justify-between gap-5 min-h-[164px]"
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
          MOST WATCHED SERIES (Monthly Viewing Activity completely removed)
          ============================================================ */}
      {episodeAnalytics.mostWatchedSeries && (
        <section
          aria-label="Most Watched Series"
          className="min-w-0 w-full overflow-hidden insights-cinema-bg rounded-[26px] sm:rounded-[30px] p-5 sm:p-6"
        >
          <div className="min-w-0 w-full rounded-2xl border-2 border-[#20e6d2]/50 bg-[#0b1515]/90 p-4 sm:p-5 flex flex-col sm:flex-row items-center text-center sm:text-left justify-between gap-4 overflow-hidden">
            <div className="flex flex-col sm:flex-row items-center gap-3.5 min-w-0 w-full">
              <div
                className="shrink-0 w-11 h-11 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center"
                style={{ backgroundColor: 'var(--accent-aqua)', color: '#0c0f0e' }}
              >
                <Tv size={19} strokeWidth={2.6} />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-mono-num text-[11px] font-bold tracking-[0.06em] text-[#20e6d2]">
                  Most watched series
                </p>
                <p className="font-display font-bold text-base sm:text-lg text-[#f6f2e8] leading-snug break-words line-clamp-2">
                  {episodeAnalytics.mostWatchedSeries.title}
                </p>
              </div>
            </div>
            <p className="shrink-0 font-mono-num text-xs sm:text-sm font-bold text-[#ffd13b] px-3 py-1.5 rounded-xl border border-[#ffd13b]/40 bg-[#17140a]">
              {episodeAnalytics.mostWatchedSeries.count}{' '}
              {episodeAnalytics.mostWatchedSeries.count === 1 ? 'episode' : 'episodes'} ·{' '}
              {formatWatchtime(episodeAnalytics.mostWatchedSeries.minutes)}
            </p>
          </div>
        </section>
      )}

      {(trackerError || playlistsError) && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-[#e63946] bg-[#210d10]/90 p-4 text-xs sm:text-sm text-[#ffe3e6]"
        >
          {trackerError || playlistsError}
        </div>
      )}

      {/* ============================================================
          EMPTY PROMPT IF NO WATCHED TITLES YET
          ============================================================ */}
      {!isTitlesLoading && !playlistsError && stats.totalTitlesWatched === 0 && episodeAnalytics.totalEpisodesWatched === 0 && (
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
        <section aria-label="Overall Watching Insights" className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 min-w-0 w-full">
          {/* Lifetime Distribution */}
          <div className="min-w-0 w-full max-w-full lg:col-span-5 insights-cinema-bg rounded-[26px] sm:rounded-[30px] p-4 sm:p-6 lg:p-7 space-y-5 overflow-hidden">
            <div className="min-w-0">
              <p className="font-mono-num text-[10px] font-bold tracking-[0.08em] text-[#ffd13b]">
                Lifetime Distribution
              </p>
              <h3 className="mt-0.5 font-display font-black text-lg sm:text-xl text-[#f6f2e8] break-words">
                Movies vs Series
              </h3>
            </div>

            <div className="min-w-0 w-full rounded-2xl border-2 border-[#354a45] bg-[#0b1211]/88 p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-4 sm:gap-5 overflow-hidden">
              <div className="relative shrink-0 w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center">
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
                  <span className="font-display font-black text-lg sm:text-xl text-[#f6f2e8] leading-none">
                    {stats.totalTitlesWatched}
                  </span>
                  <span className="font-mono-num text-[9px] tracking-wider text-[#98aba2]">
                    Unique
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 w-full sm:flex-1 min-w-0 font-mono-num text-xs">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[#c8ff2e] shrink-0">
                    <Film size={13} />
                    Movies
                  </span>
                  <strong className="text-[#f6f2e8] truncate">
                    {stats.moviesWatched} ({movieSharePct}%)
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[#20e6d2] shrink-0">
                    <Tv size={13} />
                    Series
                  </span>
                  <strong className="text-[#f6f2e8] truncate">
                    {stats.seriesCompleted} ({seriesSharePct}%)
                  </strong>
                </div>
              </div>
            </div>

            {/* Top Themes / Keywords */}
            <div className="space-y-3 pt-2 border-t border-[#354a45] min-w-0">
              <div className="flex items-center gap-2 font-mono-num text-[11px] font-bold tracking-[0.06em] text-[#ffd13b]">
                <Sparkles size={13} className="shrink-0" />
                Recurring Themes
              </div>
              {tasteProfile.topKeywords.length === 0 ? (
                <p className="text-xs text-[#a9bbb3]">
                  {metadataLoading
                    ? 'Loading TMDB theme keywords...'
                    : 'Theme keywords will appear as TMDB metadata loads.'}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2 min-w-0">
                  {tasteProfile.topKeywords.slice(0, 8).map((kw) => (
                    <span
                      key={kw.id}
                      className="max-w-full break-words font-mono-num text-[11px] font-bold px-2.5 py-1 rounded-lg border border-[#ffd13b]/45 bg-[#12150e]/90 text-[#ffe68a]"
                    >
                      {toTitleCase(kw.name)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Genres & Decades */}
          <div className="min-w-0 w-full max-w-full lg:col-span-7 insights-cinema-bg rounded-[26px] sm:rounded-[30px] p-4 sm:p-6 lg:p-7 space-y-6 overflow-hidden">
            <div className="space-y-3.5 min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0">
                <h3 className="font-display font-black text-lg sm:text-xl text-[#f6f2e8] break-words">
                  Top Watched Genres
                </h3>
                <span className="font-mono-num text-[10px] text-[#a9bbb3] shrink-0">
                  Unique titles across all playlists
                </span>
              </div>

              {topGenres.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#4d6760] p-4 text-xs text-[#a9bbb3]">
                  {metadataLoading
                    ? 'Fetching TMDB genre metadata...'
                    : 'Genre insights populate automatically from your watched titles.'}
                </p>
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
                        <div className="flex items-center justify-between gap-2 text-xs font-mono-num min-w-0">
                          <span className="font-bold text-[#f6f2e8] truncate min-w-0">
                            {idx + 1}. {genre.name}
                          </span>
                          <span className="text-[#cdd8d1] font-bold shrink-0">{genre.count}</span>
                        </div>
                        <div className="h-3 w-full rounded-full bg-[#0d1514] border border-[#2f423d] overflow-hidden">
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
            <div className="space-y-3.5 pt-2 border-t border-[#354a45] min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0">
                <h4 className="font-display font-black text-base sm:text-lg text-[#f6f2e8] break-words">
                  Favourite Release Decades
                </h4>
                <span className="font-mono-num text-[10px] text-[#a9bbb3] shrink-0">
                  {decadeBreakdown.covered}/{stats.totalTitlesWatched} with release dates
                </span>
              </div>

              {decadeBreakdown.rows.length === 0 ? (
                <p className="text-xs text-[#a9bbb3]">
                  No release dates available yet for watched titles.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                  {decadeBreakdown.rows.map((dec, idx) => (
                    <div
                      key={dec.label}
                      className="min-w-0 w-full overflow-hidden rounded-xl border-2 border-[#354a45] bg-[#0b1211]/88 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono-num text-xs min-w-0">
                        <span
                          className="font-bold truncate min-w-0"
                          style={{ color: idx === 0 ? '#ffd13b' : '#f6f2e8' }}
                        >
                          {dec.label}
                          {idx === 0 ? ' (Top)' : ''}
                        </span>
                        <span className="text-[#cdd8d1] shrink-0">{dec.count}</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#131e1d] overflow-hidden">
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
            <div className="lg:col-span-12 grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 min-w-0 w-full">
              <div className="min-w-0 w-full max-w-full overflow-hidden insights-cinema-bg rounded-[26px] sm:rounded-[28px] p-4 sm:p-6 space-y-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Clapperboard size={18} className="text-[#c8ff2e] shrink-0" />
                  <h4 className="font-display font-black text-base sm:text-lg text-[#f6f2e8] break-words min-w-0">
                    Directors &amp; Creators
                  </h4>
                </div>
                {topDirectors.length === 0 ? (
                  <p className="text-xs text-[#a9bbb3]">
                    Loading creator credits from TMDB...
                  </p>
                ) : (
                  <div className="space-y-2.5 min-w-0">
                    {topDirectors.map((person) => (
                      <div
                        key={person.name}
                        className="min-w-0 w-full overflow-hidden rounded-xl border border-[#354a45] bg-[#0b1211]/86 px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 overflow-hidden">
                          <p className="font-display font-bold text-xs text-[#f6f2e8] truncate">
                            {person.name}
                          </p>
                          <p className="text-[11px] text-[#a9bbb3] truncate">
                            {person.titles.slice(0, 3).join(', ')}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono-num text-[11px] font-bold text-[#c8ff2e] px-2 py-0.5 rounded-md bg-[#121c14] border border-[#c8ff2e]/30">
                          {person.titles.length}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="min-w-0 w-full max-w-full overflow-hidden insights-cinema-bg rounded-[26px] sm:rounded-[28px] p-4 sm:p-6 space-y-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Users size={18} className="text-[#20e6d2] shrink-0" />
                  <h4 className="font-display font-black text-base sm:text-lg text-[#f6f2e8] break-words min-w-0">
                    Frequently Watched Cast
                  </h4>
                </div>
                {topCast.length === 0 ? (
                  <p className="text-xs text-[#a9bbb3]">
                    Loading cast credits from TMDB...
                  </p>
                ) : (
                  <div className="space-y-2.5 min-w-0">
                    {topCast.map((actor) => (
                      <div
                        key={actor.name}
                        className="min-w-0 w-full overflow-hidden rounded-xl border border-[#354a45] bg-[#0b1211]/86 px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 overflow-hidden">
                          <p className="font-display font-bold text-xs text-[#f6f2e8] truncate">
                            {actor.name}
                          </p>
                          <p className="text-[11px] text-[#a9bbb3] truncate">
                            {actor.titles.slice(0, 3).join(', ')}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono-num text-[11px] font-bold text-[#20e6d2] px-2 py-0.5 rounded-md bg-[#0f1b1a] border border-[#20e6d2]/30">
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

      {/* ============================================================
          WATCH HISTORY LOG (Manual & Playlist-Generated Entries Coexisting)
          ============================================================ */}
      {historyLogItems.length > 0 && (
        <section
          aria-label="Watch History Log"
          className="min-w-0 w-full max-w-full overflow-hidden insights-cinema-bg rounded-[26px] sm:rounded-[30px] p-4 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#2f4540] pb-3.5 min-w-0">
            <h3 className="font-display font-black text-lg sm:text-xl text-[#f6f2e8] break-words">
              Watch History Log ({historyLogItems.length})
            </h3>
            <span className="font-mono-num text-[10px] text-[#a9bbb3] shrink-0">
              Includes Manual &amp; Hidden Calendar Entries
            </span>
          </div>

          <div className="space-y-2.5 max-h-[460px] overflow-y-auto clean-scroll pr-1">
            {historyLogItems.slice(0, visibleHistoryCount).map((entry) => {
              const isEp = entry.kind === 'episode';
              const thumb = isEp ? getStillUrl(entry.stillPath, 'w300') : null;
              return (
                <div
                  key={entry.id}
                  className="min-w-0 rounded-2xl border-2 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'rgba(13, 21, 20, 0.94)',
                    borderColor: isEp
                      ? 'rgba(32, 230, 210, 0.4)'
                      : 'rgba(200, 255, 46, 0.4)',
                    boxShadow: '0 4px 0 0 #070a09',
                  }}
                >
                  <div className="flex items-center gap-3.5 flex-1 min-w-0">
                    {isEp && thumb ? (
                      <div className="shrink-0 w-20 sm:w-24 aspect-video rounded-xl overflow-hidden border-2 border-[#0c0f0e]">
                        <img
                          src={thumb}
                          alt={`${entry.title} – ${entry.subtitle}`}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="shrink-0 w-12 aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#0c0f0e]">
                        <PosterArtwork
                          posterPath={entry.posterPath}
                          title={entry.title}
                          mediaType={isEp ? 'tv' : 'movie'}
                          size="w185"
                          className="w-full h-full"
                        />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[10px]">
                        <span
                          className="ink-sharp font-bold px-2 py-0.5 rounded-md border border-[#0c0f0e] inline-flex items-center gap-1"
                          style={{
                            backgroundColor: isEp
                              ? 'var(--accent-aqua)'
                              : 'var(--accent-lime)',
                            color: '#0c0f0e',
                          }}
                        >
                          {isEp ? (
                            <Tv size={10} strokeWidth={2.8} />
                          ) : (
                            <Film size={10} strokeWidth={2.8} />
                          )}
                          {isEp ? 'Episode' : 'Movie'}
                        </span>
                        {entry.source === 'manual' && (
                          <span className="font-bold px-2 py-0.5 rounded-md border border-[#ffd13b]/45 bg-[#1b1709] text-[#ffd13b]">
                            Manual
                          </span>
                        )}
                        {entry.hiddenFromCalendar && (
                          <span className="font-bold px-2 py-0.5 rounded-md border border-[#ff5a26]/45 bg-[#22120e] text-[#ff9a73]">
                            Hidden From Cal
                          </span>
                        )}
                        {entry.runtimeMinutes ? (
                          <span className="inline-flex items-center gap-1 text-[#ffd13b] font-bold">
                            <Clock size={10} />
                            {entry.runtimeMinutes} Min
                          </span>
                        ) : null}
                      </div>
                      <p className="font-display font-bold text-xs sm:text-sm text-[#f6f2e8] line-clamp-1">
                        {entry.title}
                      </p>
                      <p className="text-[11px] text-[#cdd8d1] line-clamp-1">
                        {entry.subtitle}
                      </p>
                    </div>
                  </div>

                  <span className="shrink-0 font-mono-num text-[11px] font-bold text-[#ffd13b] self-end sm:self-center">
                    {formatCalendarDate(entry.date)}
                  </span>
                </div>
              );
            })}
          </div>

          {historyLogItems.length > visibleHistoryCount && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleHistoryCount((prev) => prev + 60)}
                className="btn-3d btn-3d-surface h-9 px-4 text-xs"
              >
                Show More ({historyLogItems.length - visibleHistoryCount} Remaining)
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
