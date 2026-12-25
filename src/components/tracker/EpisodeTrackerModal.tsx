import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Film,
  Tv,
  X,
} from 'lucide-react';
import type {
  TmdbEpisodeDetail,
  TmdbSeasonDetails,
  TmdbSeasonSummary,
} from '../../types';
import {
  fetchMediaDetailedMetadata,
  fetchTvSeasonDetails,
  fetchTvSeasonsList,
  getBackdropUrl,
  getStillUrl,
  getTmdbConfigMessage,
  isTmdbConfigured,
} from '../../lib/tmdb';
import {
  formatDurationCompact,
  formatShortCalendarDate,
  getTodayIstIso,
} from '../../lib/dateTz';
import { toTitleCase } from '../../lib/format';
import { useTracker } from '../../context/TrackerContext';
import { PosterArtwork } from '../PosterArtwork';
import { CinemaLoader } from '../CinemaLoader';

interface EpisodeTrackerModalProps {
  open: boolean;
  seriesId: number;
  seriesTitle: string;
  seriesPosterPath: string | null;
  isMarkedCompletedInPlaylist: boolean;
  onMarkSeriesCompleted?: () => void;
  onSyncSeriesWatched?: (watched: boolean) => void;
  onClose: () => void;
}

const SEASON_STORAGE_PREFIX = 'watch_as:tracker_season:';
const lastSeasonBySeries = new Map<number, number>();

function getSavedSeasonForSeries(seriesId: number): number | null {
  if (lastSeasonBySeries.has(seriesId)) {
    return lastSeasonBySeries.get(seriesId) ?? null;
  }
  try {
    const raw = window.localStorage.getItem(`${SEASON_STORAGE_PREFIX}${seriesId}`);
    if (raw === null) return null;
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 0) {
      lastSeasonBySeries.set(seriesId, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function saveSeasonForSeries(seriesId: number, seasonNumber: number): void {
  lastSeasonBySeries.set(seriesId, seasonNumber);
  try {
    window.localStorage.setItem(
      `${SEASON_STORAGE_PREFIX}${seriesId}`,
      String(seasonNumber)
    );
  } catch {
    // Ignore storage access errors
  }
}

export const EpisodeTrackerModal: React.FC<EpisodeTrackerModalProps> = ({
  open,
  seriesId,
  seriesTitle,
  seriesPosterPath,
  isMarkedCompletedInPlaylist,
  onMarkSeriesCompleted,
  onSyncSeriesWatched,
  onClose,
}) => {
  const {
    error: trackerError,
    missingTables,
    getEpisodeRecord,
    getSeriesEpisodeStats,
    getMediaLog,
    upsertEpisodeProgress,
    bulkMarkSeasonWatched,
    markAllSeriesEpisodesWatched,
    toggleEpisodeCalendarExclusion,
    updateEpisodeWatchedDate,
  } = useTracker();

  const [seasons, setSeasons] = useState<TmdbSeasonSummary[]>([]);
  const [totalRegularEpisodes, setTotalRegularEpisodes] = useState(0);
  const [backdropPath, setBackdropPath] = useState<string | null>(null);
  const [loadingSeasons, setLoadingSeasons] = useState(false);
  const [seasonsError, setSeasonsError] = useState<string | null>(null);

  const [activeSeasonNum, setActiveSeasonNum] = useState<number | null>(() =>
    getSavedSeasonForSeries(seriesId)
  );
  const [seasonDetailsMap, setSeasonDetailsMap] = useState<
    Record<number, TmdbSeasonDetails>
  >({});
  const [loadingSeasonNum, setLoadingSeasonNum] = useState<number | null>(null);
  const [seasonErrorMap, setSeasonErrorMap] = useState<Record<number, string>>({});
  const [busyEpKey, setBusyEpKey] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Refs keep callbacks & cache checks stable without triggering season resets
  const onCloseRef = useRef(onClose);
  const loadedSeriesIdRef = useRef<number | null>(null);
  const seasonDetailsRef = useRef<Record<number, TmdbSeasonDetails>>({});

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    seasonDetailsRef.current = seasonDetailsMap;
  }, [seasonDetailsMap]);

  const handleSelectSeason = useCallback(
    (seasonNumber: number) => {
      setActiveSeasonNum(seasonNumber);
      saveSeasonForSeries(seriesId, seasonNumber);
    },
    [seriesId]
  );

  const seriesStats = useMemo(
    () => getSeriesEpisodeStats(seriesId),
    [getSeriesEpisodeStats, seriesId]
  );

  const seriesLog = useMemo(
    () => getMediaLog(seriesId, 'tv'),
    [getMediaLog, seriesId]
  );

  // Escape key handler isolated so inline onClose changes never reset selected season
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Load seasons & backdrop ONLY when opening a genuinely new series (never on re-renders)
  useEffect(() => {
    if (!open) return;
    if (!isTmdbConfigured) {
      setSeasonsError(getTmdbConfigMessage());
      return;
    }

    const isNewSeries = loadedSeriesIdRef.current !== seriesId;
    if (!isNewSeries) {
      // Preserve existing seasons, episode cache, and selected season for this series
      return;
    }

    const controller = new AbortController();
    let finished = false;
    loadedSeriesIdRef.current = seriesId;
    setLoadingSeasons(true);
    setSeasonsError(null);

    const savedSeason = getSavedSeasonForSeries(seriesId);
    setActiveSeasonNum(savedSeason);
    setSeasons([]);
    setTotalRegularEpisodes(0);
    setBackdropPath(null);
    setSeasonDetailsMap({});
    seasonDetailsRef.current = {};
    setSeasonErrorMap({});

    void fetchMediaDetailedMetadata(seriesId, 'tv', controller.signal)
      .then((meta) => {
        if (!controller.signal.aborted && meta.backdrop_path) {
          setBackdropPath(meta.backdrop_path);
        }
      })
      .catch(() => undefined);

    fetchTvSeasonsList(seriesId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        finished = true;
        setSeasons(res.seasons);
        setTotalRegularEpisodes(res.totalEpisodes);

        setActiveSeasonNum((current) => {
          // Keep current selection if it still exists for this series
          if (
            current !== null &&
            res.seasons.some((s) => s.season_number === current)
          ) {
            saveSeasonForSeries(seriesId, current);
            return current;
          }
          // Otherwise restore previously saved season for this series if still valid
          const saved = getSavedSeasonForSeries(seriesId);
          if (
            saved !== null &&
            res.seasons.some((s) => s.season_number === saved)
          ) {
            return saved;
          }
          // Fall back to first regular season (or first available) only for a brand new series
          const firstRegular =
            res.seasons.find((s) => s.season_number > 0) || res.seasons[0];
          const fallback = firstRegular ? firstRegular.season_number : null;
          if (fallback !== null) {
            saveSeasonForSeries(seriesId, fallback);
          }
          return fallback;
        });
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          loadedSeriesIdRef.current = null;
          setSeasonsError(
            err instanceof Error ? err.message : 'Could Not Load Seasons From TMDB.'
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSeasons(false);
      });

    return () => {
      controller.abort();
      if (!finished && loadedSeriesIdRef.current === seriesId) {
        loadedSeriesIdRef.current = null;
      }
    };
  }, [open, seriesId]);

  // Lazy-load active season's episode list (cached in memory + localStorage)
  useEffect(() => {
    if (!open || activeSeasonNum === null) return;
    if (seasonDetailsRef.current[activeSeasonNum]) return;

    const targetSeriesId = seriesId;
    const targetSeasonNum = activeSeasonNum;
    const controller = new AbortController();
    setLoadingSeasonNum(targetSeasonNum);
    setSeasonErrorMap((prev) => {
      const next = { ...prev };
      delete next[targetSeasonNum];
      return next;
    });

    fetchTvSeasonDetails(targetSeriesId, targetSeasonNum, controller.signal)
      .then((details) => {
        if (controller.signal.aborted) return;
        setSeasonDetailsMap((prev) => {
          const next = { ...prev, [targetSeasonNum]: details };
          seasonDetailsRef.current = next;
          return next;
        });
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setSeasonErrorMap((prev) => ({
            ...prev,
            [targetSeasonNum]:
              err instanceof Error ? err.message : 'Could Not Load Episodes.',
          }));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSeasonNum(null);
      });

    return () => controller.abort();
  }, [open, activeSeasonNum, seriesId]);

  const regularWatchedCount = useMemo(() => {
    let sum = 0;
    for (const s of seasons) {
      if (s.season_number > 0) {
        sum += seriesStats.watchedBySeason.get(s.season_number) || 0;
      }
    }
    return sum;
  }, [seasons, seriesStats.watchedBySeason]);

  const overallPercent =
    totalRegularEpisodes > 0
      ? Math.min(100, Math.round((regularWatchedCount / totalRegularEpisodes) * 100))
      : 0;

  const allRegularWatched =
    totalRegularEpisodes > 0 && regularWatchedCount >= totalRegularEpisodes;

  const activeSeasonSummary = useMemo(
    () => seasons.find((s) => s.season_number === activeSeasonNum) || null,
    [seasons, activeSeasonNum]
  );

  const activeSeasonDetails =
    activeSeasonNum !== null ? seasonDetailsMap[activeSeasonNum] : undefined;

  const activeSeasonWatched =
    activeSeasonNum !== null
      ? seriesStats.watchedBySeason.get(activeSeasonNum) || 0
      : 0;

  const activeSeasonTotal = activeSeasonSummary?.episode_count || 0;
  const activeSeasonPct =
    activeSeasonTotal > 0
      ? Math.min(100, Math.round((activeSeasonWatched / activeSeasonTotal) * 100))
      : 0;

  const handleToggleEpisode = useCallback(
    async (seasonNum: number, ep: TmdbEpisodeDetail) => {
      const rec = getEpisodeRecord(seriesId, seasonNum, ep.episode_number);
      const nextWatched = !(rec?.watched ?? false);
      const key = `${seasonNum}-${ep.episode_number}`;
      setBusyEpKey(key);
      const res = await upsertEpisodeProgress({
        series_tmdb_id: seriesId,
        series_title: seriesTitle,
        series_poster_path: seriesPosterPath,
        season_number: seasonNum,
        episode_number: ep.episode_number,
        episode_tmdb_id: ep.id,
        episode_name: ep.name,
        still_path: ep.still_path,
        runtime_minutes: ep.runtime,
        watched: nextWatched,
        watched_on: nextWatched ? rec?.watched_on || getTodayIstIso() : null,
        exclude_from_calendar:
          rec?.exclude_from_calendar ?? seriesLog?.exclude_from_calendar ?? false,
      });
      setBusyEpKey(null);

      // Keep overall series status consistent with actual episode completion
      if (!res.error && onSyncSeriesWatched && seasonNum > 0 && totalRegularEpisodes > 0) {
        const prevWatchedBool = rec?.watched ?? false;
        const delta = nextWatched === prevWatchedBool ? 0 : nextWatched ? 1 : -1;
        const projectedRegularWatched = Math.max(0, regularWatchedCount + delta);
        if (projectedRegularWatched >= totalRegularEpisodes && !isMarkedCompletedInPlaylist) {
          onSyncSeriesWatched(true);
        } else if (projectedRegularWatched < totalRegularEpisodes && isMarkedCompletedInPlaylist) {
          onSyncSeriesWatched(false);
        }
      }
    },
    [
      seriesId,
      seriesTitle,
      seriesPosterPath,
      seriesLog,
      getEpisodeRecord,
      upsertEpisodeProgress,
      onSyncSeriesWatched,
      totalRegularEpisodes,
      regularWatchedCount,
      isMarkedCompletedInPlaylist,
    ]
  );

  const handleDateChange = useCallback(
    async (seasonNum: number, ep: TmdbEpisodeDetail, nextDate: string) => {
      const key = `${seasonNum}-${ep.episode_number}`;
      setBusyEpKey(key);
      await updateEpisodeWatchedDate(
        seriesId,
        seasonNum,
        ep.episode_number,
        nextDate
      );
      setBusyEpKey(null);
    },
    [seriesId, updateEpisodeWatchedDate]
  );

  const handleToggleEpCalendar = useCallback(
    async (seasonNum: number, ep: TmdbEpisodeDetail) => {
      const rec = getEpisodeRecord(seriesId, seasonNum, ep.episode_number);
      const nextExclude = !(rec?.exclude_from_calendar ?? false);
      const key = `${seasonNum}-${ep.episode_number}`;
      setBusyEpKey(key);
      await toggleEpisodeCalendarExclusion(
        {
          series_tmdb_id: seriesId,
          series_title: seriesTitle,
          series_poster_path: seriesPosterPath,
          season_number: seasonNum,
          episode_number: ep.episode_number,
          episode_tmdb_id: ep.id,
          episode_name: ep.name,
          still_path: ep.still_path,
          runtime_minutes: ep.runtime,
          watched: rec?.watched ?? false,
          watched_on: rec?.watched_on ?? null,
        },
        nextExclude
      );
      setBusyEpKey(null);
    },
    [
      seriesId,
      seriesTitle,
      seriesPosterPath,
      getEpisodeRecord,
      toggleEpisodeCalendarExclusion,
    ]
  );

  const handleMarkSeason = useCallback(
    async (seasonNum: number, watched: boolean) => {
      const details = seasonDetailsMap[seasonNum];
      if (!details || details.episodes.length === 0) return;
      setBulkBusy(true);
      const today = getTodayIstIso();
      const res = await bulkMarkSeasonWatched(
        details.episodes.map((ep) => ({
          series_tmdb_id: seriesId,
          series_title: seriesTitle,
          series_poster_path: seriesPosterPath,
          season_number: seasonNum,
          episode_number: ep.episode_number,
          episode_tmdb_id: ep.id,
          episode_name: ep.name,
          still_path: ep.still_path,
          runtime_minutes: ep.runtime,
          watched,
          watched_on: watched ? today : null,
          exclude_from_calendar:
            getEpisodeRecord(seriesId, seasonNum, ep.episode_number)
              ?.exclude_from_calendar ?? seriesLog?.exclude_from_calendar ?? false,
        }))
      );
      setBulkBusy(false);

      if (!res.error && onSyncSeriesWatched && seasonNum > 0 && totalRegularEpisodes > 0) {
        const currentSeasonWatched = seriesStats.watchedBySeason.get(seasonNum) || 0;
        const nextSeasonWatched = watched ? details.episodes.length : 0;
        const projectedRegularWatched = Math.max(
          0,
          regularWatchedCount - currentSeasonWatched + nextSeasonWatched
        );
        if (projectedRegularWatched >= totalRegularEpisodes && !isMarkedCompletedInPlaylist) {
          onSyncSeriesWatched(true);
        } else if (projectedRegularWatched < totalRegularEpisodes && isMarkedCompletedInPlaylist) {
          onSyncSeriesWatched(false);
        }
      }
    },
    [
      seasonDetailsMap,
      bulkMarkSeasonWatched,
      seriesId,
      seriesTitle,
      seriesPosterPath,
      seriesLog,
      getEpisodeRecord,
      onSyncSeriesWatched,
      totalRegularEpisodes,
      regularWatchedCount,
      seriesStats.watchedBySeason,
      isMarkedCompletedInPlaylist,
    ]
  );

  const handleMarkAllSeasons = useCallback(async () => {
    setBulkBusy(true);
    const res = await markAllSeriesEpisodesWatched(
      seriesId,
      seriesTitle,
      seriesPosterPath,
      getTodayIstIso(),
      seriesLog?.exclude_from_calendar ?? false
    );
    setBulkBusy(false);
    if (
      !res.error &&
      res.data &&
      res.data.failedSeasons.length === 0 &&
      res.data.markedCount > 0 &&
      onSyncSeriesWatched &&
      !isMarkedCompletedInPlaylist
    ) {
      onSyncSeriesWatched(true);
    }
  }, [
    markAllSeriesEpisodesWatched,
    seriesId,
    seriesTitle,
    seriesPosterPath,
    seriesLog,
    onSyncSeriesWatched,
    isMarkedCompletedInPlaylist,
  ]);

  const backdropUrl = getBackdropUrl(backdropPath, 'w1280');

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center p-2.5 sm:p-5 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="episode-tracker-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/84"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 16 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="relative w-full max-w-6xl rounded-[30px] border-2 border-[#20e6d2]/65 bg-[#0b1212] overflow-hidden max-h-[92vh] flex flex-col"
            style={{
              boxShadow:
                '0 1px 0 rgba(255,255,255,0.14) inset, 0 36px 90px -10px rgba(0,0,0,0.96), 0 0 48px -12px rgba(32,230,210,0.45)',
            }}
          >
            {/* Slim glowing top bar */}
            <div
              aria-hidden="true"
              className="h-[3px] w-full shrink-0"
              style={{
                background:
                  'linear-gradient(90deg, var(--accent-aqua) 0%, var(--accent-lime) 55%, var(--accent-gold) 100%)',
              }}
            />

            {/* ============================================================
                CINEMATIC HERO BANNER WITH REAL TMDB BACKDROP
                ============================================================ */}
            <div className="relative shrink-0 overflow-hidden border-b-2 border-[#293d39] bg-[#0b1212]">
              {backdropUrl && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-35"
                  style={{
                    backgroundImage: `url(${backdropUrl})`,
                    filter: 'blur(2px) saturate(1.1)',
                  }}
                />
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(105deg, rgba(7,12,12,0.95) 0%, rgba(9,16,16,0.82) 55%, rgba(7,12,12,0.92) 100%)',
                }}
              />

              <button
                type="button"
                onClick={onClose}
                aria-label="Close Episode Tracker"
                className="btn-3d btn-3d-surface w-9 h-9 !p-0 absolute top-4 right-4 z-20"
              >
                <X size={17} />
              </button>

              <div className="relative z-10 p-5 sm:p-6 lg:p-7 flex flex-col md:flex-row md:items-center gap-5">
                {/* Framed Series Poster */}
                <div
                  className="shrink-0 w-20 sm:w-24 aspect-[2/3] rounded-2xl overflow-hidden border-[2.5px]"
                  style={{
                    borderColor: allRegularWatched
                      ? 'var(--accent-lime)'
                      : 'var(--accent-aqua)',
                    boxShadow:
                      '0 14px 30px rgba(0,0,0,0.75), 0 0 24px -6px rgba(32,230,210,0.5)',
                  }}
                >
                  <PosterArtwork
                    posterPath={seriesPosterPath}
                    title={seriesTitle}
                    mediaType="tv"
                    size="w342"
                    className="w-full h-full"
                  />
                </div>

                {/* Title, Progress Ring Stats & Global Controls */}
                <div className="flex-1 min-w-0 space-y-3 pr-8">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="ink-sharp font-mono-num text-[10px] font-bold px-2.5 py-0.5 rounded-lg border-2 border-[#0c0f0e] inline-flex items-center gap-1"
                      style={{
                        backgroundColor: allRegularWatched
                          ? 'var(--accent-lime)'
                          : 'var(--accent-aqua)',
                        color: '#0c0f0e',
                      }}
                    >
                      <Tv size={11} strokeWidth={2.8} />
                      Episode Tracker
                    </span>

                    <span className="font-mono-num text-xs font-bold text-[#c8ff2e]">
                      {regularWatchedCount}/{totalRegularEpisodes} Episodes Watched
                    </span>

                    {seriesStats.totalRuntimeMinutes > 0 && (
                      <span className="inline-flex items-center gap-1 font-mono-num text-xs font-bold text-[#ffd13b]">
                        <Clock size={12} />
                        {formatDurationCompact(seriesStats.totalRuntimeMinutes)} Logged
                      </span>
                    )}
                  </div>

                  <h2
                    id="episode-tracker-title"
                    className="font-display font-black text-2xl sm:text-3xl text-[#f6f2e8] leading-tight headline-extrude truncate"
                  >
                    {seriesTitle}
                  </h2>

                  {/* Progress Bar + Percentage */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 max-w-2xl">
                    <div className="flex-1 h-3 rounded-full bg-[#111c1b] border border-[#2f4540] overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${overallPercent}%` }}
                        transition={{ duration: 0.4, ease: 'easeOut' }}
                        className="h-full rounded-full"
                        style={{
                          background:
                            overallPercent >= 100
                              ? 'var(--accent-lime)'
                              : 'linear-gradient(90deg, var(--accent-aqua), var(--accent-lime))',
                          boxShadow:
                            overallPercent > 0
                              ? '0 0 12px rgba(200,255,46,0.5)'
                              : 'none',
                        }}
                      />
                    </div>
                    <span
                      className="font-display font-black text-sm shrink-0"
                      style={{
                        color: overallPercent >= 100 ? '#c8ff2e' : '#ffd13b',
                      }}
                    >
                      {overallPercent}% Complete
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {!allRegularWatched && seasons.length > 0 && (
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={() => void handleMarkAllSeasons()}
                        className="btn-3d btn-3d-lime h-9 px-4 text-[11px]"
                      >
                        <CheckCircle2 size={14} strokeWidth={2.7} />
                        {bulkBusy ? 'Updating...' : 'Mark All Episodes Watched'}
                      </button>
                    )}

                    {allRegularWatched &&
                      !isMarkedCompletedInPlaylist &&
                      onMarkSeriesCompleted && (
                        <button
                          type="button"
                          onClick={onMarkSeriesCompleted}
                          className="btn-3d btn-3d-lime h-9 px-4 text-[11px]"
                        >
                          <CheckCircle2 size={14} strokeWidth={2.7} />
                          Mark Series Completed In Watchlist
                        </button>
                      )}

                    <span className="font-mono-num text-[10px] text-[#9fb3ab]">
                      Timezone: Asia/Kolkata (IST)
                    </span>
                  </div>
                </div>
              </div>

              {/* Season Pill Selector Strip */}
              {!loadingSeasons && !seasonsError && seasons.length > 0 && (
                <div className="relative z-10 px-5 sm:px-6 lg:px-7 pb-4 pt-1 flex items-center gap-2 overflow-x-auto clean-scroll">
                  {seasons.map((season) => {
                    const active = activeSeasonNum === season.season_number;
                    const watchedCnt =
                      seriesStats.watchedBySeason.get(season.season_number) || 0;
                    const totalCnt = season.episode_count || 0;
                    const done = totalCnt > 0 && watchedCnt >= totalCnt;

                    return (
                      <button
                        key={season.id}
                        type="button"
                        onClick={() => handleSelectSeason(season.season_number)}
                        className="relative shrink-0 inline-flex items-center gap-2 h-10 px-4 rounded-xl border-2 font-display font-bold text-xs whitespace-nowrap transition-[transform,border-color,background-color] duration-150 cursor-pointer hover:-translate-y-0.5"
                        style={{
                          backgroundColor: active
                            ? 'var(--accent-aqua)'
                            : done
                              ? 'rgba(200, 255, 46, 0.14)'
                              : 'rgba(13, 21, 20, 0.92)',
                          borderColor: active
                            ? '#0c0f0e'
                            : done
                              ? 'var(--accent-lime)'
                              : '#344a45',
                          color: active ? '#0c0f0e' : '#f6f2e8',
                          boxShadow: active
                            ? '0 3px 0 0 var(--accent-aqua-rim), 0 0 18px -4px var(--accent-aqua-glow)'
                            : '0 3px 0 0 #070a09',
                        }}
                      >
                        <span className={active ? 'ink-sharp' : ''}>
                          {season.season_number > 0
                            ? `Season ${season.season_number}`
                            : 'Specials'}
                        </span>
                        <span
                          className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded-md inline-flex items-center gap-1"
                          style={{
                            backgroundColor: active
                              ? 'rgba(12,15,14,0.18)'
                              : done
                                ? 'var(--accent-lime)'
                                : '#172523',
                            color: active
                              ? '#0c0f0e'
                              : done
                                ? '#0c0f0e'
                                : '#cdd8d1',
                          }}
                        >
                          {done && <Check size={10} strokeWidth={3} />}
                          {watchedCnt}/{totalCnt}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ============================================================
                SCROLLABLE SEASON EPISODES GRID
                ============================================================ */}
            <div className="clean-scroll flex-1 overflow-y-auto p-4 sm:p-6 lg:p-7 space-y-5 bg-[#090f0f]">
              {missingTables && trackerError && (
                <div
                  role="alert"
                  className="rounded-2xl border-2 border-[#ffd13b] bg-[#1e190b] p-4 text-xs text-[#ffe68a]"
                >
                  {trackerError}
                </div>
              )}

              {loadingSeasons && <CinemaLoader compact label="Loading Seasons From TMDB" />}

              {!loadingSeasons && seasonsError && (
                <div
                  role="alert"
                  className="rounded-2xl border-2 border-[#e63946] bg-[#210d10] p-5 text-sm text-[#f6f2e8]"
                >
                  {seasonsError}
                </div>
              )}

              {!loadingSeasons && !seasonsError && seasons.length === 0 && (
                <div className="py-12 text-center text-sm text-[#cdd8d1]">
                  No Season Information Returned By TMDB For This Series.
                </div>
              )}

              {/* Active Season Header & Bulk Actions */}
              {activeSeasonSummary && (
                <div className="rounded-2xl border-2 border-[#2d423e] bg-[#0f1817] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="font-display font-black text-lg sm:text-xl text-[#f6f2e8]">
                        {activeSeasonSummary.name}
                      </h3>
                      <span
                        className="font-mono-num text-xs font-bold"
                        style={{
                          color: activeSeasonPct >= 100 ? '#c8ff2e' : '#20e6d2',
                        }}
                      >
                        {activeSeasonSummary.season_number > 0
                          ? `Season ${activeSeasonSummary.season_number}: ${activeSeasonWatched}/${activeSeasonTotal} Episodes Watched`
                          : `${activeSeasonWatched}/${activeSeasonTotal} Specials Watched`}
                      </span>
                    </div>
                    <div className="h-2 max-w-md rounded-full bg-[#182624] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${activeSeasonPct}%`,
                          backgroundColor:
                            activeSeasonPct >= 100
                              ? 'var(--accent-lime)'
                              : 'var(--accent-aqua)',
                        }}
                      />
                    </div>
                  </div>

                  {activeSeasonDetails && activeSeasonDetails.episodes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={() =>
                          void handleMarkSeason(activeSeasonSummary.season_number, true)
                        }
                        className="btn-3d btn-3d-lime h-9 px-3.5 text-[11px]"
                      >
                        <CheckCircle2 size={13} strokeWidth={2.7} />
                        Mark Season Watched
                      </button>
                      {activeSeasonWatched > 0 && (
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() =>
                            void handleMarkSeason(
                              activeSeasonSummary.season_number,
                              false
                            )
                          }
                          className="btn-3d btn-3d-surface h-9 px-3.5 text-[11px]"
                        >
                          Clear Season
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeSeasonNum !== null && loadingSeasonNum === activeSeasonNum && (
                <CinemaLoader compact label={`Loading Season ${activeSeasonNum}`} />
              )}

              {activeSeasonNum !== null && seasonErrorMap[activeSeasonNum] && (
                <div
                  role="alert"
                  className="rounded-2xl border-2 border-[#e63946] bg-[#210d10] p-4 text-xs text-[#f6f2e8]"
                >
                  {seasonErrorMap[activeSeasonNum]}
                </div>
              )}

              {/* Widescreen Cinematic Episode Card Grid */}
              {activeSeasonDetails && activeSeasonNum !== null && (
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeSeasonNum}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18 }}
                    className="grid gap-4 sm:gap-5 grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
                  >
                    {activeSeasonDetails.episodes.map((ep, idx) => {
                      const rec = getEpisodeRecord(
                        seriesId,
                        activeSeasonNum,
                        ep.episode_number
                      );
                      const watched = rec?.watched ?? false;
                      const excluded = rec?.exclude_from_calendar ?? false;
                      const watchedOn = rec?.watched_on || '';
                      const busy =
                        busyEpKey === `${activeSeasonNum}-${ep.episode_number}`;
                      const stillUrl = getStillUrl(ep.still_path, 'w500');

                      return (
                        <motion.article
                          key={ep.id}
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.2,
                            delay: Math.min(idx * 0.02, 0.22),
                          }}
                          className="group rounded-[22px] border-2 overflow-hidden flex flex-col transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-1"
                          style={{
                            backgroundColor: watched ? '#111a14' : '#0f1717',
                            borderColor: watched
                              ? 'var(--accent-lime)'
                              : '#2b3e3a',
                            boxShadow: watched
                              ? '0 5px 0 0 #060908, 0 0 22px -10px rgba(200,255,46,0.42)'
                              : '0 5px 0 0 #060908',
                          }}
                        >
                          {/* 16:9 Episode Artwork Header */}
                          <div className="relative aspect-video bg-[#131f1e] overflow-hidden border-b-2 border-[#253632]">
                            {stillUrl ? (
                              <img
                                src={stillUrl}
                                alt={ep.name}
                                loading="lazy"
                                decoding="async"
                                className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 ${
                                  watched ? 'brightness-90' : ''
                                }`}
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[#516a63]">
                                <Film size={26} />
                                <span className="font-mono-num text-[10px]">
                                  No Preview Image
                                </span>
                              </div>
                            )}

                            {/* Gradient vignette for crisp pill contrast */}
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0"
                              style={{
                                background:
                                  'linear-gradient(180deg, rgba(8,12,12,0.55) 0%, transparent 45%, rgba(8,12,12,0.72) 100%)',
                              }}
                            />

                            {/* Top Stamps */}
                            <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                              <span
                                className="ink-sharp font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border-2 border-[#0c0f0e]"
                                style={{
                                  backgroundColor: watched
                                    ? 'var(--accent-lime)'
                                    : 'var(--accent-aqua)',
                                  color: '#0c0f0e',
                                }}
                              >
                                E{String(ep.episode_number).padStart(2, '0')}
                              </span>

                              {ep.runtime && (
                                <span className="inline-flex items-center gap-1 font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#ffd13b]/55 bg-[#0c1110]/90 text-[#ffd13b]">
                                  <Clock size={10} />
                                  {ep.runtime} Min
                                </span>
                              )}
                            </div>

                            {/* Bottom Status Badge */}
                            <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                              {ep.air_date && (
                                <span className="font-mono-num text-[10px] text-[#dce6e0] px-1.5 py-0.5 rounded bg-[#0a1010]/85">
                                  {formatShortCalendarDate(ep.air_date)}
                                </span>
                              )}
                              {watched && (
                                <span className="ml-auto inline-flex items-center gap-1 font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#0c0f0e] bg-[#c8ff2e] text-[#0c0f0e]">
                                  <CheckCircle2 size={11} strokeWidth={3} />
                                  Watched
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Card Body */}
                          <div className="flex-1 p-3.5 sm:p-4 flex flex-col justify-between gap-3">
                            <div className="space-y-1.5">
                              <h4 className="font-display font-bold text-sm text-[#f6f2e8] line-clamp-1 group-hover:text-[#ffd13b] transition-colors">
                                {toTitleCase(ep.name)}
                              </h4>
                              <p className="text-[11px] leading-relaxed text-[#a8bbb3] line-clamp-2 min-h-[2.1rem]">
                                {ep.overview
                                  ? toTitleCase(ep.overview)
                                  : 'No Episode Synopsis Available.'}
                              </p>
                            </div>

                            {/* Date Picker (visible when watched) */}
                            {watched && (
                              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#2c403c] bg-[#0a1110] px-2.5 py-1.5">
                                <span className="font-mono-num text-[10px] font-bold text-[#9fb3ab]">
                                  Watched On
                                </span>
                                <input
                                  type="date"
                                  value={watchedOn}
                                  disabled={busy}
                                  onChange={(e) =>
                                    void handleDateChange(
                                      activeSeasonNum,
                                      ep,
                                      e.target.value
                                    )
                                  }
                                  aria-label={`Date Watched For Episode ${ep.episode_number}`}
                                  className="bg-transparent font-mono-num text-[10px] font-bold text-[#ffd13b] focus:outline-none cursor-pointer [color-scheme:dark]"
                                />
                              </div>
                            )}

                            {/* Action Row */}
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleToggleEpisode(activeSeasonNum, ep)
                                }
                                aria-pressed={watched}
                                className={`btn-3d flex-1 h-9 px-3 text-[10px] tracking-wider ${
                                  watched ? 'btn-3d-lime' : 'btn-3d-surface'
                                }`}
                              >
                                {watched ? (
                                  <CheckCircle2 size={13} strokeWidth={2.8} />
                                ) : (
                                  <Circle size={13} strokeWidth={2.4} />
                                )}
                                {watched ? 'Watched' : 'Unwatched'}
                              </button>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleToggleEpCalendar(activeSeasonNum, ep)
                                }
                                aria-pressed={excluded}
                                title={
                                  excluded
                                    ? 'Hidden From Calendar — Click To Include Again'
                                    : 'Do Not Add To Calendar'
                                }
                                className={`btn-3d h-9 px-2.5 text-[10px] shrink-0 ${
                                  excluded ? 'btn-3d-tangerine' : 'btn-3d-surface'
                                }`}
                              >
                                {excluded ? (
                                  <CalendarOff size={13} strokeWidth={2.6} />
                                ) : (
                                  <Calendar size={13} strokeWidth={2.5} />
                                )}
                                {excluded ? 'Hidden' : 'Cal'}
                              </button>
                            </div>
                          </div>
                        </motion.article>
                      );
                    })}
                  </motion.div>
                </AnimatePresence>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
