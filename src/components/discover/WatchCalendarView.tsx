import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarDays,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  Trash2,
  Tv,
} from 'lucide-react';
import { usePlaylists } from '../../context/PlaylistContext';
import { useTracker } from '../../context/TrackerContext';
import { getStillUrl } from '../../lib/tmdb';
import {
  formatCalendarDate,
  formatDurationCompact,
  formatEpisodeCode,
  getCurrentIstYearMonth,
  getTodayIstIso,
  MONTH_NAMES,
} from '../../lib/dateTz';
import type { EpisodeProgressRecord, MovieWatchLogRecord } from '../../types';
import { PosterArtwork } from '../PosterArtwork';
import { CinemaLoader } from '../CinemaLoader';
import { ConfirmModal } from '../ConfirmModal';
import { YearlyViewingReport } from './YearlyViewingReport';
import { AddManualWatchModal } from './AddManualWatchModal';

interface CalendarActivityItem {
  id: string;
  source: 'playlist' | 'manual';
  manualEntryId?: string;
  kind: 'movie' | 'episode';
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  title: string;
  subtitle: string;
  displayLine: string;
  posterPath: string | null;
  stillPath: string | null;
  runtimeMinutes: number | null;
  // Original keys for inline editing
  tmdbId: number;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeCode?: string;
  episodeName?: string;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const WatchCalendarView: React.FC = () => {
  const { playlists, loading: playlistsLoading, hydrated: playlistsHydrated } = usePlaylists();
  const {
    episodes,
    mediaLogs,
    manualEntries,
    loading,
    hydrated: trackerHydrated,
    error,
    missingTables,
    refreshTracker,
    updateEpisodeWatchedDate,
    toggleEpisodeCalendarExclusion,
    updateMediaWatchedDate,
    toggleMediaCalendarExclusion,
    updateManualWatchDate,
    toggleManualCalendarExclusion,
    deleteManualWatchEntry,
  } = useTracker();
  const calendarLoading = loading || playlistsLoading || !trackerHydrated || !playlistsHydrated;

  const initialYm = useMemo(() => getCurrentIstYearMonth(), []);
  const todayIso = useMemo(() => getTodayIstIso(), []);

  const [viewYear, setViewYear] = useState(initialYm.year);
  const [viewMonth, setViewMonth] = useState(initialYm.month);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualToDelete, setManualToDelete] = useState<CalendarActivityItem | null>(null);
  const [deletingManual, setDeletingManual] = useState(false);

  // Single Source of Truth: track watched items AND active playlist TV series IDs
  // so orphaned episode_progress rows from series not in any playlist never appear.
  const { playlistWatchedKeys, playlistSeriesIds } = useMemo(() => {
    const watchedKeys = new Set<string>();
    const seriesIds = new Set<number>();
    for (const pl of playlists) {
      for (const item of pl.items) {
        if (item.media_type === 'tv') seriesIds.add(item.tmdb_id);
        if (item.watched) watchedKeys.add(`${item.media_type}:${item.tmdb_id}`);
      }
    }
    return { playlistWatchedKeys: watchedKeys, playlistSeriesIds: seriesIds };
  }, [playlists]);

  const { hiddenSeriesIds, hiddenMovieIds } = useMemo(() => {
    const seriesSet = new Set<number>();
    const movieSet = new Set<number>();
    for (const log of mediaLogs) {
      if (!log.exclude_from_calendar) continue;
      if (log.media_type === 'tv') seriesSet.add(log.tmdb_id);
      else movieSet.add(log.tmdb_id);
    }
    return { hiddenSeriesIds: seriesSet, hiddenMovieIds: movieSet };
  }, [mediaLogs]);

  // Calendar-visible raw records (shared by YearlyViewingReport + Monthly Calendar Grid + List View)
  // Coexists cleanly with strictly separate manual_watch_entries records.
  const { visibleEpisodes, visibleMovies } = useMemo(() => {
    const playlistEps = episodes.filter(
      (ep) =>
        ep.watched &&
        playlistSeriesIds.has(ep.series_tmdb_id) &&
        !ep.exclude_from_calendar &&
        !hiddenSeriesIds.has(ep.series_tmdb_id) &&
        Boolean(ep.watched_on)
    );
    const playlistMovies = mediaLogs.filter(
      (log) =>
        log.media_type === 'movie' &&
        !log.exclude_from_calendar &&
        !hiddenMovieIds.has(log.tmdb_id) &&
        Boolean(log.watched_on) &&
        playlistWatchedKeys.has(`movie:${log.tmdb_id}`)
    );

    const manualVisibleEps: EpisodeProgressRecord[] = [];
    const manualVisibleMovies: MovieWatchLogRecord[] = [];
    for (const m of manualEntries) {
      if (m.exclude_from_calendar || !m.watched_on) continue;
      if (m.media_type === 'tv' && m.season_number !== null && m.episode_number !== null) {
        manualVisibleEps.push({
          id: `manual:${m.id}`,
          user_id: m.user_id,
          series_tmdb_id: m.tmdb_id,
          series_title: m.title,
          series_poster_path: m.poster_path,
          season_number: m.season_number,
          episode_number: m.episode_number,
          episode_tmdb_id: m.episode_tmdb_id,
          episode_name: m.episode_name,
          still_path: m.still_path,
          runtime_minutes: m.runtime_minutes,
          watched: true,
          watched_on: m.watched_on,
          watched_at: m.watched_at,
          exclude_from_calendar: m.exclude_from_calendar,
          created_at: m.created_at,
          updated_at: m.updated_at,
        });
      } else if (m.media_type === 'movie') {
        manualVisibleMovies.push({
          id: `manual:${m.id}`,
          user_id: m.user_id,
          tmdb_id: m.tmdb_id,
          media_type: 'movie',
          title: m.title,
          poster_path: m.poster_path,
          release_date: m.release_date,
          runtime_minutes: m.runtime_minutes,
          watched_on: m.watched_on,
          watched_at: m.watched_at,
          exclude_from_calendar: m.exclude_from_calendar,
          created_at: m.created_at,
          updated_at: m.updated_at,
        });
      }
    }

    return {
      visibleEpisodes: [...playlistEps, ...manualVisibleEps],
      visibleMovies: [...playlistMovies, ...manualVisibleMovies],
    };
  }, [episodes, mediaLogs, manualEntries, hiddenSeriesIds, hiddenMovieIds, playlistWatchedKeys, playlistSeriesIds]);

  // Strictly include ONLY watched & non-hidden dated records (playlist + manual)
  const visibleActivities = useMemo<CalendarActivityItem[]>(() => {
    const items: CalendarActivityItem[] = [];

    for (const ep of visibleEpisodes) {
      if (!ep.watched_on) continue;
      const isManual = ep.id.startsWith('manual:');
      const manualId = isManual ? ep.id.slice('manual:'.length) : undefined;
      const code = formatEpisodeCode(ep.season_number, ep.episode_number);
      const epName = ep.episode_name || `Episode ${ep.episode_number}`;
      items.push({
        id: isManual ? ep.id : `ep:${ep.id}`,
        source: isManual ? 'manual' : 'playlist',
        manualEntryId: manualId,
        kind: 'episode',
        date: ep.watched_on.slice(0, 10),
        title: ep.series_title,
        subtitle: epName,
        displayLine: `${ep.series_title} – ${code} – ${epName}`,
        posterPath: ep.series_poster_path,
        stillPath: ep.still_path,
        runtimeMinutes: ep.runtime_minutes,
        tmdbId: ep.series_tmdb_id,
        seasonNumber: ep.season_number,
        episodeNumber: ep.episode_number,
        episodeCode: code,
        episodeName: epName,
      });
    }

    for (const log of visibleMovies) {
      if (!log.watched_on) continue;
      const isManual = log.id.startsWith('manual:');
      const manualId = isManual ? log.id.slice('manual:'.length) : undefined;
      items.push({
        id: isManual ? log.id : `mv:${log.id}`,
        source: isManual ? 'manual' : 'playlist',
        manualEntryId: manualId,
        kind: 'movie',
        date: log.watched_on.slice(0, 10),
        title: log.title,
        subtitle: 'Movie',
        displayLine: `${log.title} – Movie`,
        posterPath: log.poster_path,
        stillPath: null,
        runtimeMinutes: log.runtime_minutes,
        tmdbId: log.tmdb_id,
      });
    }

    return items.sort((a, b) => b.date.localeCompare(a.date));
  }, [visibleEpisodes, visibleMovies]);

  const byDate = useMemo(() => {
    const map = new Map<string, CalendarActivityItem[]>();
    for (const item of visibleActivities) {
      const list = map.get(item.date) || [];
      list.push(item);
      map.set(item.date, list);
    }
    // Keep same-date items in crisp predictable order: movies first, then series A–Z, season, episode
    for (const list of map.values()) {
      list.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'movie' ? -1 : 1;
        const tCmp = a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
        if (tCmp !== 0) return tCmp;
        const sA = a.seasonNumber ?? 0;
        const sB = b.seasonNumber ?? 0;
        if (sA !== sB) return sA - sB;
        return (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0);
      });
    }
    return map;
  }, [visibleActivities]);

  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;

  const monthSummary = useMemo(() => {
    let movies = 0;
    let eps = 0;
    let totalMinutes = 0;
    let activeDays = 0;
    const daysSet = new Set<string>();

    for (const item of visibleActivities) {
      if (!item.date.startsWith(monthPrefix)) continue;
      daysSet.add(item.date);
      if (item.kind === 'movie') movies += 1;
      else eps += 1;
      totalMinutes += item.runtimeMinutes || 0;
    }
    activeDays = daysSet.size;
    return { movies, eps, totalMinutes, activeDays, total: movies + eps };
  }, [visibleActivities, monthPrefix]);

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayOffset = new Date(viewYear, viewMonth, 1).getDay();

  const calendarCells = useMemo(() => {
    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < firstDayOffset; i += 1) cells.push({ day: null, iso: null });
    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(
        d
      ).padStart(2, '0')}`;
      cells.push({ day: d, iso });
    }
    return cells;
  }, [viewYear, viewMonth, daysInMonth, firstDayOffset]);

  const groupedList = useMemo(() => {
    const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));
    return dates.map((date) => ({ date, items: byDate.get(date) || [] }));
  }, [byDate]);

  const selectedItems = byDate.get(selectedDate) || [];

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const now = getCurrentIstYearMonth();
    setViewYear(now.year);
    setViewMonth(now.month);
    setSelectedDate(getTodayIstIso());
  };

  const handleHideFromCalendar = async (item: CalendarActivityItem) => {
    setBusyId(item.id);
    if (item.source === 'manual' && item.manualEntryId) {
      const res = await toggleManualCalendarExclusion(item.manualEntryId, true);
      if (res.error) {
        console.error('[WATCH AS][Calendar] Hide Manual Entry Failed:', res.error);
      }
      setBusyId(null);
      return;
    }
    if (
      item.kind === 'episode' &&
      item.seasonNumber !== undefined &&
      item.episodeNumber !== undefined
    ) {
      const res = await toggleEpisodeCalendarExclusion(
        {
          series_tmdb_id: item.tmdbId,
          series_title: item.title,
          series_poster_path: item.posterPath,
          season_number: item.seasonNumber,
          episode_number: item.episodeNumber,
          episode_tmdb_id: null,
          episode_name: item.episodeName || '',
          still_path: item.stillPath,
          runtime_minutes: item.runtimeMinutes,
          watched: true,
          watched_on: item.date,
        },
        true
      );
      if (res.error) {
        console.error('[WATCH AS][Calendar] Hide Episode Failed:', res.error);
      }
    } else {
      const res = await toggleMediaCalendarExclusion(
        {
          tmdb_id: item.tmdbId,
          media_type: 'movie',
          title: item.title,
          poster_path: item.posterPath,
          release_date: null,
          runtime_minutes: item.runtimeMinutes,
        },
        true
      );
      if (res.error) {
        console.error('[WATCH AS][Calendar] Hide Movie Failed:', res.error);
      }
    }
    setBusyId(null);
  };

  const handleDateEdit = async (item: CalendarActivityItem, nextDate: string) => {
    if (!nextDate) return;
    setBusyId(item.id);
    if (item.source === 'manual' && item.manualEntryId) {
      const res = await updateManualWatchDate(item.manualEntryId, nextDate);
      if (res.error) {
        console.error('[WATCH AS][Calendar] Manual Date Update Failed:', res.error);
      } else {
        setSelectedDate(nextDate);
      }
      setBusyId(null);
      return;
    }
    if (
      item.kind === 'episode' &&
      item.seasonNumber !== undefined &&
      item.episodeNumber !== undefined
    ) {
      const res = await updateEpisodeWatchedDate(
        item.tmdbId,
        item.seasonNumber,
        item.episodeNumber,
        nextDate
      );
      if (res.error) {
        console.error('[WATCH AS][Calendar] Episode Date Update Failed:', res.error);
      } else {
        setSelectedDate(nextDate);
      }
    } else {
      const res = await updateMediaWatchedDate(item.tmdbId, 'movie', nextDate);
      if (res.error) {
        console.error('[WATCH AS][Calendar] Movie Date Update Failed:', res.error);
      } else {
        setSelectedDate(nextDate);
      }
    }
    setBusyId(null);
  };

  const handleConfirmDeleteManual = async () => {
    if (!manualToDelete?.manualEntryId) return;
    setDeletingManual(true);
    const res = await deleteManualWatchEntry(manualToDelete.manualEntryId);
    setDeletingManual(false);
    setManualToDelete(null);
    if (res.error) {
      console.error('[WATCH AS][Calendar] Delete Manual Entry Failed:', res.error);
    }
  };

  // Dedicated stacked card for the narrow right-side Selected Date panel.
  // Eliminates all horizontal squeezing and overlapping for long movie/series/episode names.
  const renderDayPanelCard = (item: CalendarActivityItem) => {
    const isEp = item.kind === 'episode';
    const thumb = isEp ? getStillUrl(item.stillPath, 'w300') : null;
    const busy = busyId === item.id;
    const accent = isEp ? 'var(--accent-aqua)' : 'var(--accent-lime)';
    const borderTint = isEp ? 'rgba(32, 230, 210, 0.42)' : 'rgba(200, 255, 46, 0.42)';

    return (
      <article
        key={item.id}
        className="relative w-full min-w-0 overflow-hidden rounded-2xl border-2 bg-[#0b1312] p-3.5 space-y-3 transition-colors"
        style={{
          borderColor: borderTint,
          boxShadow: '0 4px 0 0 #070a09',
        }}
      >
        {/* Left Color Accent Rail */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-3 bottom-3 w-[3px] rounded-r-full"
          style={{ backgroundColor: accent }}
        />

        {/* Top Row: Media Thumbnail + Wrapping Title & Episode Info */}
        <div className="flex items-start gap-3 min-w-0 pl-1">
          {isEp && thumb ? (
            <div className="shrink-0 w-20 aspect-video rounded-xl overflow-hidden border-2 border-[#0c0f0e] bg-[#13201e] mt-0.5">
              <img
                src={thumb}
                alt={item.displayLine}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="shrink-0 w-12 aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#0c0f0e] bg-[#13201e]">
              <PosterArtwork
                posterPath={item.posterPath}
                title={item.title}
                mediaType={isEp ? 'tv' : 'movie'}
                size="w185"
                className="w-full h-full"
              />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[10px]">
              <span
                className="ink-sharp font-bold px-1.5 py-0.5 rounded-md border border-[#0c0f0e] inline-flex items-center gap-1"
                style={{
                  backgroundColor: accent,
                  color: '#0c0f0e',
                }}
              >
                {isEp ? <Tv size={10} strokeWidth={2.8} /> : <Film size={10} strokeWidth={2.8} />}
                {isEp ? 'Episode' : 'Movie'}
              </span>
              {isEp && item.episodeCode && (
                <span className="font-bold px-1.5 py-0.5 rounded-md border border-[#20e6d2]/45 bg-[#0e2020] text-[#20e6d2]">
                  {item.episodeCode}
                </span>
              )}
              {item.runtimeMinutes ? (
                <span className="inline-flex items-center gap-1 text-[#ffd13b] font-bold">
                  <Clock size={10} />
                  {item.runtimeMinutes} Min
                </span>
              ) : null}
              {item.source === 'manual' && (
                <span className="font-bold px-1.5 py-0.5 rounded-md border border-[#ffd13b]/45 bg-[#1b1709] text-[#ffd13b]">
                  Manual
                </span>
              )}
            </div>

            <p className="font-display font-bold text-sm text-[#f6f2e8] leading-snug break-words">
              {item.title}
            </p>
            {isEp && (
              <p className="text-xs text-[#b7cbc3] leading-snug break-words">
                {item.subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Dedicated Bottom Action Strip (Never competes for horizontal space with text) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#1e302d] pl-1">
          <input
            type="date"
            disabled={busy}
            value={item.date}
            onChange={(e) => void handleDateEdit(item, e.target.value)}
            aria-label={`Change Watched Date For ${item.displayLine}`}
            className="input-3d !py-1.5 !px-2.5 !w-auto flex-1 min-w-[130px] max-w-[175px] font-mono-num text-[10.5px] [color-scheme:dark]"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleHideFromCalendar(item)}
              title="Exclude From Calendar (Keeps History & Stats)"
              className="btn-3d btn-3d-surface h-8 px-2.5 text-[10.5px] hover:!border-[#ff5a26] hover:!text-[#ff9b75]"
            >
              <CalendarOff size={12} />
              Hide
            </button>
            {item.source === 'manual' && item.manualEntryId && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setManualToDelete(item)}
                aria-label={`Delete Manual Entry ${item.displayLine}`}
                title="Delete Manual Entry"
                className="btn-3d btn-3d-surface h-8 w-8 !p-0 hover:!border-[#e63946] hover:!text-[#ff6b7a]"
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </div>
      </article>
    );
  };

  // Dedicated editorial timeline card for the full-width Chronological List View.
  const renderListViewCard = (item: CalendarActivityItem) => {
    const isEp = item.kind === 'episode';
    const thumb = isEp ? getStillUrl(item.stillPath, 'w300') : null;
    const busy = busyId === item.id;
    const accent = isEp ? 'var(--accent-aqua)' : 'var(--accent-lime)';
    const borderTint = isEp ? 'rgba(32, 230, 210, 0.38)' : 'rgba(200, 255, 46, 0.38)';

    return (
      <article
        key={item.id}
        className="group relative w-full min-w-0 overflow-hidden rounded-[20px] border-2 bg-[#0b1312] hover:bg-[#0e1817] p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center gap-4 transition-colors"
        style={{
          borderColor: borderTint,
          boxShadow: '0 4px 0 0 #070a09',
        }}
      >
        {/* Left Color Accent Rail */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-3 bottom-3 w-[4px] rounded-r-full"
          style={{ backgroundColor: accent }}
        />

        <div className="flex items-start sm:items-center gap-3.5 flex-1 min-w-0 pl-1.5">
          {isEp && thumb ? (
            <div className="shrink-0 w-24 sm:w-28 aspect-video rounded-xl overflow-hidden border-2 border-[#0c0f0e] bg-[#13201e]">
              <img
                src={thumb}
                alt={item.displayLine}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="shrink-0 w-12 sm:w-14 aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#0c0f0e] bg-[#13201e]">
              <PosterArtwork
                posterPath={item.posterPath}
                title={item.title}
                mediaType={isEp ? 'tv' : 'movie'}
                size="w185"
                className="w-full h-full"
              />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[10px]">
              <span
                className="ink-sharp font-bold px-2 py-0.5 rounded-md border border-[#0c0f0e] inline-flex items-center gap-1"
                style={{
                  backgroundColor: accent,
                  color: '#0c0f0e',
                }}
              >
                {isEp ? <Tv size={10} strokeWidth={2.8} /> : <Film size={10} strokeWidth={2.8} />}
                {isEp ? 'Series Episode' : 'Movie'}
              </span>
              {isEp && item.episodeCode && (
                <span className="font-bold px-2 py-0.5 rounded-md border border-[#20e6d2]/45 bg-[#0f2120] text-[#20e6d2]">
                  {item.episodeCode}
                </span>
              )}
              {item.runtimeMinutes ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#ffd13b]/30 bg-[#17150a] text-[#ffd13b] font-bold">
                  <Clock size={10} />
                  {item.runtimeMinutes} Min
                </span>
              ) : null}
              {item.source === 'manual' && (
                <span className="font-bold px-2 py-0.5 rounded-md border border-[#ffd13b]/45 bg-[#1b1709] text-[#ffd13b]">
                  Manual
                </span>
              )}
            </div>

            <p className="font-display font-bold text-sm sm:text-base text-[#f6f2e8] leading-snug break-words">
              {item.title}
            </p>
            <p className="text-xs sm:text-[13px] text-[#b5c9c1] leading-snug break-words">
              {isEp ? item.subtitle : 'Feature Film'}
            </p>
          </div>
        </div>

        <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 pt-3 md:pt-0 border-t md:border-t-0 border-[#1e302d] pl-1.5 md:pl-0 w-full md:w-auto">
          <input
            type="date"
            disabled={busy}
            value={item.date}
            onChange={(e) => void handleDateEdit(item, e.target.value)}
            aria-label={`Change Watched Date For ${item.displayLine}`}
            className="input-3d !py-1.5 !px-2.5 !w-auto flex-1 sm:flex-initial min-w-[130px] font-mono-num text-[11px] [color-scheme:dark]"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleHideFromCalendar(item)}
            title="Exclude From Calendar (Keeps History & Stats)"
            className="btn-3d btn-3d-surface h-9 px-3 text-[11px] hover:!border-[#ff5a26] hover:!text-[#ff9b75]"
          >
            <CalendarOff size={13} />
            Hide
          </button>
          {item.source === 'manual' && item.manualEntryId && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setManualToDelete(item)}
              aria-label={`Delete Manual Entry ${item.displayLine}`}
              title="Delete Manual Entry"
              className="btn-3d btn-3d-surface h-9 w-9 !p-0 hover:!border-[#e63946] hover:!text-[#ff6b7a]"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-7 min-w-0">
      {/* NEW: Yearly Viewing Report (2025 - 2150) strictly above Monthly Report */}
      <YearlyViewingReport
        visibleEpisodes={visibleEpisodes}
        visibleMovies={visibleMovies}
      />

      {/* Cinematic Calendar Header + Controls (Monthly Report) */}
      <section className="window-inside-hero-bg rounded-[28px] sm:rounded-[32px] border-2 border-[#20e6d2]/55 p-4 sm:p-8 space-y-6 min-w-0 overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-3.5">
            <div
              className="shrink-0 w-12 h-12 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center"
              style={{
                backgroundColor: 'var(--accent-aqua)',
                color: '#0c0f0e',
                boxShadow:
                  '0 3px 0 0 var(--accent-aqua-rim), 0 0 22px -4px var(--accent-aqua-glow)',
              }}
            >
              <CalendarDays size={22} strokeWidth={2.6} />
            </div>
            <div>
              <p className="font-mono-num text-[10px] font-bold tracking-[0.14em] text-[#20e6d2]">
                Watch Calendar · Asia/Kolkata (IST)
              </p>
              <h2 className="font-display font-black text-2xl sm:text-4xl text-[#f6f2e8] headline-extrude">
                {MONTH_NAMES[viewMonth]} {viewYear}
              </h2>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-center lg:justify-end gap-2.5 w-full lg:w-auto">
            <div className="inline-flex items-center justify-center gap-1.5 px-2 pt-2 pb-2.5 rounded-2xl border-2 border-[#354a45] bg-[#0b1211] self-center">
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`btn-3d h-7 px-3 text-[10px] !rounded-[10px] whitespace-nowrap ${
                  viewMode === 'calendar' ? 'btn-3d-aqua' : '!border-0 !bg-transparent !text-[#cdd8d1] !shadow-none'
                }`}
              >
                <LayoutGrid size={12} />
                Calendar
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`btn-3d h-7 px-3 text-[10px] !rounded-[10px] whitespace-nowrap ${
                  viewMode === 'list' ? 'btn-3d-lime' : '!border-0 !bg-transparent !text-[#cdd8d1] !shadow-none'
                }`}
              >
                <List size={12} />
                List View
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {viewMode === 'calendar' && (
                <>
                  <button
                    type="button"
                    onClick={goPrevMonth}
                    aria-label="Previous Month"
                    className="btn-3d btn-3d-surface w-9 h-9 !p-0 shrink-0"
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={goToday}
                    className="btn-3d btn-3d-tangerine h-9 px-3.5 text-[11px] whitespace-nowrap shrink-0"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={goNextMonth}
                    aria-label="Next Month"
                    className="btn-3d btn-3d-surface w-9 h-9 !p-0 shrink-0"
                  >
                    <ChevronRight size={17} />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setManualModalOpen(true)}
                className="btn-3d btn-3d-lime h-9 px-3.5 text-[11px] whitespace-nowrap shrink-0"
              >
                <Plus size={14} strokeWidth={2.8} />
                Add Watched Titles
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => void refreshTracker()}
                aria-label="Refresh Calendar"
                className="btn-3d btn-3d-surface w-9 h-9 !p-0 shrink-0"
              >
                <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>
        </div>

        {/* Monthly Viewing Summary Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 min-w-0">
          {[
            { label: 'Movies Watched', value: monthSummary.movies, color: '#c8ff2e' },
            { label: 'Episodes Watched', value: monthSummary.eps, color: '#20e6d2' },
            {
              label: 'Total Watch Time',
              value: formatDurationCompact(monthSummary.totalMinutes),
              color: '#ffd13b',
            },
            { label: 'Active Days', value: monthSummary.activeDays, color: '#ff7a4d' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="min-w-0 rounded-2xl border-2 border-[#354a45] bg-[#0b1211]/88 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 overflow-hidden"
            >
              <span className="font-mono-num text-[10px] font-bold text-[#c7d5cf] leading-snug break-words">
                {stat.label}
              </span>
              <span
                className="font-display font-black text-lg sm:text-xl shrink-0"
                style={{ color: stat.color }}
              >
                {stat.value}
              </span>
            </div>
          ))}
        </div>

        {/* Monthly Activity Heatmap Strip */}
        <div className="space-y-1.5 min-w-0">
          <p className="font-mono-num text-[10px] text-[#cdd8d1]">
            Monthly Activity Intensity
          </p>
          <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
            {Array.from({ length: daysInMonth }, (_, i) => {
              const d = i + 1;
              const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(
                d
              ).padStart(2, '0')}`;
              const count = (byDate.get(iso) || []).length;
              const isSelected = iso === selectedDate;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => {
                    setViewMode('calendar');
                    setSelectedDate(iso);
                  }}
                  title={`${formatCalendarDate(iso)}: ${count} Item${count === 1 ? '' : 's'}`}
                  className="flex-1 min-w-0 h-2.5 rounded-full transition-all cursor-pointer"
                  style={{
                    backgroundColor:
                      count === 0
                        ? '#1a2624'
                        : count === 1
                          ? '#20e6d2'
                          : count <= 3
                            ? '#c8ff2e'
                            : '#ffd13b',
                    boxShadow: isSelected ? '0 0 0 2px #f6f2e8' : 'none',
                  }}
                />
              );
            })}
          </div>
        </div>
      </section>

      {missingTables && error && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-[#ffd13b] bg-[#1e190b] p-5 text-sm text-[#ffe68a]"
        >
          {error}
        </div>
      )}

      {calendarLoading && visibleActivities.length === 0 ? (
        <CinemaLoader compact label="Loading Watch Calendar" />
      ) : viewMode === 'calendar' ? (
        /* ============================================================
           MONTHLY CALENDAR GRID + SELECTED DAY DETAIL PANEL
           ============================================================ */
        <section className="grid lg:grid-cols-12 gap-6 min-w-0">
          <div className="min-w-0 lg:col-span-7 insights-cinema-bg rounded-[24px] sm:rounded-[30px] p-3 sm:p-6 space-y-2.5 sm:space-y-3 overflow-hidden">
            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="text-center font-mono-num text-[10px] font-bold text-[#98aba2] pb-1"
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {calendarCells.map((cell, idx) => {
                if (!cell.day || !cell.iso) {
                  return <div key={`blank-${idx}`} className="aspect-square" />;
                }

                const dayItems = byDate.get(cell.iso) || [];
                const movieCount = dayItems.filter((i) => i.kind === 'movie').length;
                const epCount = dayItems.filter((i) => i.kind === 'episode').length;
                const total = dayItems.length;
                const isSelected = selectedDate === cell.iso;
                const isToday = cell.iso === todayIso;

                return (
                  <motion.button
                    key={cell.iso}
                    type="button"
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => setSelectedDate(cell.iso!)}
                    aria-label={`${formatCalendarDate(cell.iso)}: ${total} Items Watched`}
                    className="relative aspect-square rounded-lg sm:rounded-xl border-2 flex flex-col items-center justify-between p-1 sm:p-1.5 font-mono-num cursor-pointer transition-colors"
                    style={{
                      backgroundColor: isSelected
                        ? 'rgba(255, 209, 59, 0.22)'
                        : total >= 3
                          ? 'rgba(200, 255, 46, 0.16)'
                          : total >= 1
                            ? 'rgba(32, 230, 210, 0.12)'
                            : 'rgba(11, 18, 17, 0.78)',
                      borderColor: isSelected
                        ? 'var(--accent-gold)'
                        : total > 0
                          ? movieCount > 0 && epCount > 0
                            ? '#ffd13b'
                            : epCount > 0
                              ? 'var(--accent-aqua)'
                              : 'var(--accent-lime)'
                          : isToday
                            ? '#8da69e'
                            : '#283935',
                      boxShadow: isSelected
                        ? '0 0 18px -4px rgba(255,209,59,0.65)'
                        : total > 0
                          ? '0 3px 0 0 #070a09'
                          : 'none',
                    }}
                  >
                    <span
                      className={`text-xs font-bold leading-none self-start ${
                        isToday
                          ? 'text-[#ffd13b]'
                          : total > 0 || isSelected
                            ? 'text-[#f6f2e8]'
                            : 'text-[#849991]'
                      }`}
                    >
                      {cell.day}
                    </span>

                    {total > 0 && (
                      <div className="w-full flex items-center justify-between gap-1">
                        <div className="flex items-center gap-0.5">
                          {movieCount > 0 && (
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{
                                backgroundColor: 'var(--accent-lime)',
                                boxShadow: '0 0 6px var(--accent-lime-glow)',
                              }}
                            />
                          )}
                          {epCount > 0 && (
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{
                                backgroundColor: 'var(--accent-aqua)',
                                boxShadow: '0 0 6px var(--accent-aqua-glow)',
                              }}
                            />
                          )}
                        </div>
                        <span className="text-[9px] font-bold text-[#ffd13b] leading-none">
                          {total}
                        </span>
                      </div>
                    )}
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Panel (Redesigned for zero overlap & clean long-title wrapping) */}
          <div className="min-w-0 lg:col-span-5 insights-cinema-bg rounded-[24px] sm:rounded-[30px] border-2 border-[#2f4540] p-4 sm:p-6 flex flex-col gap-4 min-h-[360px] overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b-2 border-[#263a36] pb-4 min-w-0">
              <div className="min-w-0 space-y-1">
                <p className="font-mono-num text-[10.5px] font-bold text-[#ffd13b]">
                  Selected Date Activity
                </p>
                <h3 className="font-display font-black text-xl sm:text-2xl text-[#f6f2e8] leading-tight break-words">
                  {formatCalendarDate(selectedDate)}
                </h3>
              </div>
              <span className="shrink-0 font-mono-num text-[11px] font-bold px-2.5 py-1 rounded-xl border border-[#ffd13b]/40 bg-[#19160a] text-[#ffd13b]">
                {selectedItems.length}{' '}
                {selectedItems.length === 1 ? 'Entry' : 'Entries'}
              </span>
            </div>

            {selectedItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10.5px]">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#c8ff2e]/35 bg-[#121a0f] text-[#c8ff2e] font-bold">
                  <Film size={11} />
                  {selectedItems.filter((i) => i.kind === 'movie').length} Movies
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#20e6d2]/35 bg-[#0e1c1b] text-[#20e6d2] font-bold">
                  <Tv size={11} />
                  {selectedItems.filter((i) => i.kind === 'episode').length} Episodes
                </span>
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={selectedDate}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="flex-1 space-y-3 max-h-[500px] overflow-y-auto clean-scroll pr-1 min-w-0"
              >
                {selectedItems.length === 0 ? (
                  <div className="rounded-2xl border-2 border-dashed border-[#2c403c] bg-[#0b1312]/80 py-12 px-4 text-center space-y-2.5">
                    <CalendarDays size={30} className="mx-auto text-[#4d6760]" />
                    <p className="font-display font-bold text-sm sm:text-base text-[#dce6e1]">
                      No Calendar Activity On This Date
                    </p>
                    <p className="text-xs text-[#95aba3] max-w-xs mx-auto leading-relaxed">
                      Mark A Movie Watched Or Use Add Watched Titles To Log Movies And Episodes Here.
                    </p>
                  </div>
                ) : (
                  selectedItems.map(renderDayPanelCard)
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </section>
      ) : (
        /* ============================================================
           CHRONOLOGICAL LIST VIEW (Redesigned Timeline Cards)
           ============================================================ */
        <section className="insights-cinema-bg rounded-[28px] sm:rounded-[32px] border-2 border-[#2f4540] p-4 sm:p-7 space-y-6 min-w-0 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b-2 border-[#263a36] pb-4 min-w-0">
            <div className="space-y-1 min-w-0">
              <p className="font-mono-num text-[10.5px] font-bold text-[#c8ff2e]">
                Timeline · Newest First
              </p>
              <h3 className="font-display font-black text-2xl sm:text-3xl text-[#f6f2e8] leading-tight">
                Chronological Watch Log
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 font-mono-num text-[11px]">
              <span className="px-2.5 py-1 rounded-lg border border-[#314541] bg-[#0c1413] text-[#f6f2e8] font-bold">
                {visibleActivities.length}{' '}
                {visibleActivities.length === 1 ? 'Total Entry' : 'Total Entries'}
              </span>
              <span className="px-2.5 py-1 rounded-lg border border-[#314541] bg-[#0c1413] text-[#ffd13b] font-bold">
                {groupedList.length}{' '}
                {groupedList.length === 1 ? 'Active Day' : 'Active Days'}
              </span>
            </div>
          </div>

          {groupedList.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-[#2c403c] bg-[#0b1312]/80 py-14 px-5 text-center space-y-2.5">
              <CalendarDays size={32} className="mx-auto text-[#4d6760]" />
              <p className="font-display font-bold text-base sm:text-lg text-[#f6f2e8]">
                No Dated Watch Activity Yet
              </p>
              <p className="text-xs text-[#98aba2] max-w-sm mx-auto leading-relaxed">
                Existing Watched Items Without A Recorded Date Are Never Invented Or Backfilled.
              </p>
            </div>
          ) : (
            <div className="space-y-7 min-w-0">
              {groupedList.map((group) => {
                const groupMovies = group.items.filter((i) => i.kind === 'movie').length;
                const groupEps = group.items.filter((i) => i.kind === 'episode').length;
                const summaryParts: string[] = [];
                if (groupMovies > 0) {
                  summaryParts.push(`${groupMovies} ${groupMovies === 1 ? 'Movie' : 'Movies'}`);
                }
                if (groupEps > 0) {
                  summaryParts.push(`${groupEps} ${groupEps === 1 ? 'Episode' : 'Episodes'}`);
                }
                return (
                  <div key={group.date} className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-center gap-3 min-w-0">
                      <span className="inline-flex items-center gap-2 font-display font-bold text-sm sm:text-base text-[#0c0f0e] bg-[#ffd13b] border-2 border-[#0c0f0e] px-3 py-1 rounded-xl ink-sharp shrink-0">
                        <CalendarDays size={14} strokeWidth={2.6} />
                        {formatCalendarDate(group.date)}
                      </span>
                      <span className="hidden sm:block h-[2px] flex-1 bg-[#253a36] rounded-full" />
                      <span className="font-mono-num text-[11px] font-bold text-[#a6bbb3] px-2.5 py-1 rounded-lg border border-[#2a3f3a] bg-[#0b1312] shrink-0">
                        {summaryParts.join(' · ')}
                      </span>
                    </div>
                    <div className="space-y-2.5 min-w-0">
                      {group.items.map(renderListViewCard)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <AddManualWatchModal
        open={manualModalOpen}
        defaultDate={selectedDate}
        onAdded={(addedDate) => {
          const match = addedDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
          if (match) {
            setViewYear(Number(match[1]));
            setViewMonth(Number(match[2]) - 1);
            setSelectedDate(addedDate);
          }
        }}
        onClose={() => setManualModalOpen(false)}
      />

      <ConfirmModal
        open={Boolean(manualToDelete)}
        title={`Delete "${manualToDelete?.title ?? ''}"?`}
        description="This removes only this manual watch entry from Calendar and History. Your watchlists and other watch records remain untouched."
        confirmLabel="Delete Entry"
        tone="danger"
        loading={deletingManual}
        onConfirm={() => void handleConfirmDeleteManual()}
        onCancel={() => setManualToDelete(null)}
      />
    </div>
  );
};
