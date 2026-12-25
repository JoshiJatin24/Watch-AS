import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  EpisodeProgressRecord,
  ManualWatchEntry,
  ManualWatchEntryInput,
  MediaType,
  MovieWatchLogRecord,
} from '../types';
import { supabase } from '../lib/supabase';
import { getTodayIstIso } from '../lib/dateTz';
import {
  fetchMediaDetailedMetadata,
  fetchTvSeasonDetails,
  fetchTvSeasonsList,
  isTmdbConfigured,
} from '../lib/tmdb';
import { useAuth } from './AuthContext';
import { usePreferences } from './PreferencesContext';

interface ActionResult<T = undefined> {
  data?: T;
  error: string | null;
}

function formatTrackerError(err: unknown, fallback: string): string {
  if (!err) return fallback;
  const obj = err as { code?: string; message?: string };
  const code = obj.code ? String(obj.code) : '';
  const msg = obj.message ? String(obj.message) : '';

  if (code === '42P01' || code === 'PGRST205') {
    return 'Database Tables Missing: Run supabase/migrations/005_episode_tracker_and_calendar.sql In Your Supabase SQL Editor.';
  }
  if (code === '42501') {
    return `Database Permission Denied (42501): ${msg || 'Check RLS Policies.'} Run 005_episode_tracker_and_calendar.sql.`;
  }
  if (msg) return code ? `${msg} (${code})` : msg;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function episodeKey(
  seriesId: number,
  seasonNumber: number,
  episodeNumber: number
): string {
  return `${seriesId}:s${seasonNumber}:e${episodeNumber}`;
}

export function mediaLogKey(mediaType: MediaType, tmdbId: number): string {
  return `${mediaType}:${tmdbId}`;
}

export interface UpsertEpisodeParams {
  series_tmdb_id: number;
  series_title: string;
  series_poster_path: string | null;
  season_number: number;
  episode_number: number;
  episode_tmdb_id: number | null;
  episode_name: string;
  still_path: string | null;
  runtime_minutes: number | null;
  watched: boolean;
  watched_on?: string | null;
  exclude_from_calendar?: boolean;
}

export interface UpsertMediaLogParams {
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  runtime_minutes?: number | null;
  watched_on?: string | null;
  exclude_from_calendar?: boolean;
  recordTodayIfMissing?: boolean;
}

interface TrackerContextValue {
  episodes: EpisodeProgressRecord[];
  mediaLogs: MovieWatchLogRecord[];
  manualEntries: ManualWatchEntry[];
  loading: boolean;
  hydrated: boolean;
  error: string | null;
  missingTables: boolean;
  manualMissingTable: boolean;
  refreshTracker: () => Promise<void>;
  getEpisodeRecord: (
    seriesId: number,
    seasonNumber: number,
    episodeNumber: number
  ) => EpisodeProgressRecord | undefined;
  getSeriesEpisodeStats: (seriesId: number) => {
    watchedCount: number;
    watchedBySeason: Map<number, number>;
    totalRuntimeMinutes: number;
  };
  getMediaLog: (tmdbId: number, mediaType: MediaType) => MovieWatchLogRecord | undefined;
  upsertEpisodeProgress: (
    params: UpsertEpisodeParams
  ) => Promise<ActionResult<EpisodeProgressRecord>>;
  bulkMarkSeasonWatched: (
    episodesList: UpsertEpisodeParams[]
  ) => Promise<ActionResult>;
  markAllSeriesEpisodesWatched: (
    seriesId: number,
    seriesTitle: string,
    seriesPosterPath: string | null,
    watchedDate?: string,
    defaultExcludeFromCalendar?: boolean
  ) => Promise<ActionResult<{ markedCount: number; totalSeasons: number; failedSeasons: number[] }>>;
  clearSeriesEpisodesWatched: (seriesId: number) => Promise<ActionResult>;
  updateSeriesWatchedDate: (
    seriesId: number,
    watchedOn: string
  ) => Promise<ActionResult>;
  toggleEpisodeCalendarExclusion: (
    params: UpsertEpisodeParams,
    excludeFromCalendar: boolean
  ) => Promise<ActionResult<EpisodeProgressRecord>>;
  updateEpisodeWatchedDate: (
    seriesId: number,
    seasonNumber: number,
    episodeNumber: number,
    watchedOn: string
  ) => Promise<ActionResult<EpisodeProgressRecord>>;
  upsertMediaLog: (
    params: UpsertMediaLogParams
  ) => Promise<ActionResult<MovieWatchLogRecord>>;
  toggleMediaCalendarExclusion: (
    params: Omit<UpsertMediaLogParams, 'watched_on' | 'exclude_from_calendar'>,
    excludeFromCalendar: boolean
  ) => Promise<ActionResult<MovieWatchLogRecord>>;
  updateMediaWatchedDate: (
    tmdbId: number,
    mediaType: MediaType,
    watchedOn: string
  ) => Promise<ActionResult<MovieWatchLogRecord>>;
  removeMediaWatchedDate: (
    tmdbId: number,
    mediaType: MediaType
  ) => Promise<ActionResult>;
  addManualWatchEntry: (
    input: ManualWatchEntryInput
  ) => Promise<ActionResult<ManualWatchEntry>>;
  addManualWatchEntries: (
    inputs: ManualWatchEntryInput[]
  ) => Promise<ActionResult<{ inserted: ManualWatchEntry[]; skippedCount: number }>>;
  updateManualWatchDate: (
    id: string,
    watchedOn: string
  ) => Promise<ActionResult<ManualWatchEntry>>;
  toggleManualCalendarExclusion: (
    id: string,
    excludeFromCalendar: boolean
  ) => Promise<ActionResult<ManualWatchEntry>>;
  deleteManualWatchEntry: (id: string) => Promise<ActionResult>;
}

const TrackerContext = createContext<TrackerContextValue | null>(null);

const FETCH_PAGE_SIZE = 500;

async function fetchAllUserRows<T extends { id: string }>(
  table: 'episode_progress' | 'movie_watch_logs' | 'manual_watch_entries',
  columns: string,
  userId: string
): Promise<{ data: T[]; error: { code?: string; message?: string } | null }> {
  const allRows: T[] = [];
  let from = 0;
  let totalCount: number | null = null;

  // Paginate deterministically by primary key so PostgREST's default 1,000-row cap
  // NEVER silently truncates watched episodes, seasons, or watch logs after reload.
  while (true) {
    const query = supabase!
      .from(table)
      .select(columns, from === 0 ? { count: 'exact' } : undefined)
      .eq('user_id', userId)
      .order('id', { ascending: true })
      .range(from, from + FETCH_PAGE_SIZE - 1);

    const { data, error, count } = await query;
    if (error) {
      return { data: [], error };
    }

    if (from === 0 && typeof count === 'number') {
      totalCount = count;
    }

    const batch = (data || []) as unknown as T[];
    allRows.push(...batch);

    if (batch.length === 0) break;
    if (totalCount !== null && allRows.length >= totalCount) break;
    if (totalCount === null && batch.length < FETCH_PAGE_SIZE) break;

    from += batch.length;
  }

  return { data: allRows, error: null };
}

export const TrackerProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const { recordLastUpdated } = usePreferences();

  const [episodes, setEpisodes] = useState<EpisodeProgressRecord[]>([]);
  const [mediaLogs, setMediaLogs] = useState<MovieWatchLogRecord[]>([]);
  const [manualEntries, setManualEntries] = useState<ManualWatchEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missingTables, setMissingTables] = useState(false);
  const [manualMissingTable, setManualMissingTable] = useState(false);
  const hydrated = Boolean(userId && loadedUserId === userId);

  // Live refs & sequence counters prevent stale background refreshes or rapid mutations
  // from ever overwriting newer persisted watch progress.
  const episodesRef = useRef<EpisodeProgressRecord[]>([]);
  const mediaLogsRef = useRef<MovieWatchLogRecord[]>([]);
  const manualEntriesRef = useRef<ManualWatchEntry[]>([]);
  const deletedManualIdsRef = useRef<Set<string>>(new Set());
  const manualMutationVersionRef = useRef(0);
  const refreshSeqRef = useRef(0);
  const mutationVersionRef = useRef(0);

  const commitManualEntries = useCallback(
    (
      updater:
        | ManualWatchEntry[]
        | ((prev: ManualWatchEntry[]) => ManualWatchEntry[])
    ) => {
      setManualEntries((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        manualEntriesRef.current = next;
        return next;
      });
    },
    []
  );

  const commitEpisodes = useCallback(
    (
      updater:
        | EpisodeProgressRecord[]
        | ((prev: EpisodeProgressRecord[]) => EpisodeProgressRecord[])
    ) => {
      setEpisodes((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        episodesRef.current = next;
        return next;
      });
    },
    []
  );

  const commitMediaLogs = useCallback(
    (
      updater:
        | MovieWatchLogRecord[]
        | ((prev: MovieWatchLogRecord[]) => MovieWatchLogRecord[])
    ) => {
      setMediaLogs((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        mediaLogsRef.current = next;
        return next;
      });
    },
    []
  );

  const refreshTracker = useCallback(async () => {
    if (!supabase || !userId) {
      refreshSeqRef.current += 1;
      commitEpisodes([]);
      commitMediaLogs([]);
      commitManualEntries([]);
      deletedManualIdsRef.current.clear();
      setLoadedUserId(null);
      setError(null);
      setMissingTables(false);
      setManualMissingTable(false);
      return;
    }

    const thisRefreshSeq = ++refreshSeqRef.current;
    const mutationVersionAtStart = mutationVersionRef.current;
    const manualMutationVersionAtStart = manualMutationVersionRef.current;
    setLoading(true);
    setError(null);
    setMissingTables(false);

    try {
      const [epRes, logRes, manualRes] = await Promise.all([
        fetchAllUserRows<EpisodeProgressRecord>(
          'episode_progress',
          'id, user_id, series_tmdb_id, series_title, series_poster_path, season_number, episode_number, episode_tmdb_id, episode_name, still_path, runtime_minutes, watched, watched_on, watched_at, exclude_from_calendar, created_at, updated_at',
          userId
        ),
        fetchAllUserRows<MovieWatchLogRecord>(
          'movie_watch_logs',
          'id, user_id, tmdb_id, media_type, title, poster_path, release_date, runtime_minutes, watched_on, watched_at, exclude_from_calendar, created_at, updated_at',
          userId
        ),
        fetchAllUserRows<ManualWatchEntry>(
          'manual_watch_entries',
          'id, user_id, media_type, tmdb_id, title, poster_path, release_date, season_number, episode_number, episode_tmdb_id, episode_name, still_path, runtime_minutes, watched_on, watched_at, exclude_from_calendar, entry_source, created_at, updated_at',
          userId
        ),
      ]);

      // Ignore superseded refresh responses
      if (thisRefreshSeq !== refreshSeqRef.current) return;

      const missingManual =
        manualRes.error &&
        (manualRes.error.code === '42P01' || manualRes.error.code === 'PGRST205');
      setManualMissingTable(Boolean(missingManual));
      if (!manualRes.error) {
        if (manualMutationVersionRef.current !== manualMutationVersionAtStart) {
          commitManualEntries((prev) => {
            const merged = new Map<string, ManualWatchEntry>();
            for (const row of manualRes.data) {
              if (!deletedManualIdsRef.current.has(row.id)) {
                merged.set(row.id, row);
              }
            }
            for (const row of prev) {
              const fetched = merged.get(row.id);
              if (!fetched || Date.parse(row.updated_at) >= Date.parse(fetched.updated_at)) {
                merged.set(row.id, row);
              }
            }
            return Array.from(merged.values());
          });
        } else {
          deletedManualIdsRef.current.clear();
          commitManualEntries(manualRes.data);
        }
      } else if (!missingManual) {
        console.error('[WATCH AS][Tracker] Manual Entries Load Failed:', manualRes.error);
      }

      const missingEp =
        epRes.error &&
        (epRes.error.code === '42P01' || epRes.error.code === 'PGRST205');
      const missingLog =
        logRes.error &&
        (logRes.error.code === '42P01' || logRes.error.code === 'PGRST205');

      if (missingEp || missingLog) {
        setMissingTables(true);
        setError(
          'Episode Tracker & Calendar Tables Are Not Created Yet. Run supabase/migrations/005_episode_tracker_and_calendar.sql In Your Supabase SQL Editor.'
        );
        return;
      }

      if (epRes.error) throw epRes.error;
      if (logRes.error) throw logRes.error;

      // If a user mutation finished while this refresh was in flight, DO NOT overwrite newer state
      // with an older snapshot. Keep newer local records merged over fetched rows!
      if (mutationVersionRef.current !== mutationVersionAtStart) {
        commitEpisodes((prev) => {
          const merged = new Map<string, EpisodeProgressRecord>();
          for (const row of epRes.data) {
            merged.set(episodeKey(row.series_tmdb_id, row.season_number, row.episode_number), row);
          }
          for (const row of prev) {
            const key = episodeKey(row.series_tmdb_id, row.season_number, row.episode_number);
            const fetched = merged.get(key);
            if (!fetched || Date.parse(row.updated_at) >= Date.parse(fetched.updated_at)) {
              merged.set(key, row);
            }
          }
          return Array.from(merged.values());
        });
        commitMediaLogs((prev) => {
          const merged = new Map<string, MovieWatchLogRecord>();
          for (const row of logRes.data) {
            merged.set(mediaLogKey(row.media_type, row.tmdb_id), row);
          }
          for (const row of prev) {
            const key = mediaLogKey(row.media_type, row.tmdb_id);
            const fetched = merged.get(key);
            if (!fetched || Date.parse(row.updated_at) >= Date.parse(fetched.updated_at)) {
              merged.set(key, row);
            }
          }
          return Array.from(merged.values());
        });
      } else {
        commitEpisodes(epRes.data);
        commitMediaLogs(logRes.data);
      }

      setLoadedUserId(userId);
      recordLastUpdated();
    } catch (err) {
      if (thisRefreshSeq !== refreshSeqRef.current) return;
      console.error('[WATCH AS][Tracker] Load Failed:', err);
      setLoadedUserId(userId);
      setError(
        formatTrackerError(err, 'Could Not Load Episode & Calendar Data From Supabase.')
      );
    } finally {
      if (thisRefreshSeq === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, [userId, recordLastUpdated, commitEpisodes, commitMediaLogs, commitManualEntries]);

  useEffect(() => {
    void refreshTracker();
  }, [refreshTracker]);

  const episodeMap = useMemo(() => {
    const map = new Map<string, EpisodeProgressRecord>();
    for (const ep of episodes) {
      map.set(episodeKey(ep.series_tmdb_id, ep.season_number, ep.episode_number), ep);
    }
    return map;
  }, [episodes]);

  const mediaLogMap = useMemo(() => {
    const map = new Map<string, MovieWatchLogRecord>();
    for (const log of mediaLogs) {
      map.set(mediaLogKey(log.media_type, log.tmdb_id), log);
    }
    return map;
  }, [mediaLogs]);

  const getEpisodeRecord = useCallback(
    (seriesId: number, seasonNumber: number, episodeNumber: number) =>
      episodeMap.get(episodeKey(seriesId, seasonNumber, episodeNumber)),
    [episodeMap]
  );

  const getSeriesEpisodeStats = useCallback(
    (seriesId: number) => {
      let watchedCount = 0;
      let totalRuntimeMinutes = 0;
      const watchedBySeason = new Map<number, number>();
      for (const ep of episodes) {
        if (ep.series_tmdb_id !== seriesId || !ep.watched) continue;
        watchedCount += 1;
        totalRuntimeMinutes += ep.runtime_minutes || 0;
        watchedBySeason.set(
          ep.season_number,
          (watchedBySeason.get(ep.season_number) || 0) + 1
        );
      }
      return { watchedCount, watchedBySeason, totalRuntimeMinutes };
    },
    [episodes]
  );

  const getMediaLog = useCallback(
    (tmdbId: number, mediaType: MediaType) =>
      mediaLogMap.get(mediaLogKey(mediaType, tmdbId)),
    [mediaLogMap]
  );

  const upsertEpisodeProgress = useCallback(
    async (
      params: UpsertEpisodeParams
    ): Promise<ActionResult<EpisodeProgressRecord>> => {
      if (!supabase || !user) {
        return { error: 'Please Sign In To Track Episodes.' };
      }

      const existing = episodesRef.current.find(
        (e) =>
          e.series_tmdb_id === params.series_tmdb_id &&
          e.season_number === params.season_number &&
          e.episode_number === params.episode_number
      );

      const nextWatchedOn = params.watched
        ? params.watched_on !== undefined
          ? params.watched_on
          : existing?.watched_on || getTodayIstIso()
        : null;

      const nextExclude =
        params.exclude_from_calendar !== undefined
          ? params.exclude_from_calendar
          : existing?.exclude_from_calendar ?? false;

      const payload = {
        user_id: user.id,
        series_tmdb_id: params.series_tmdb_id,
        series_title: params.series_title.trim().slice(0, 200),
        series_poster_path: params.series_poster_path,
        season_number: params.season_number,
        episode_number: params.episode_number,
        episode_tmdb_id: params.episode_tmdb_id,
        episode_name: params.episode_name.trim().slice(0, 200),
        still_path: params.still_path,
        runtime_minutes:
          typeof params.runtime_minutes === 'number' && params.runtime_minutes >= 0
            ? Math.round(params.runtime_minutes)
            : null,
        watched: params.watched,
        watched_on: nextWatchedOn,
        watched_at: params.watched ? existing?.watched_at || new Date().toISOString() : null,
        exclude_from_calendar: nextExclude,
      };

      try {
        const { data, error: upsertErr } = await supabase
          .from('episode_progress')
          .upsert(payload, {
            onConflict: 'user_id,series_tmdb_id,season_number,episode_number',
          })
          .select(
            'id, user_id, series_tmdb_id, series_title, series_poster_path, season_number, episode_number, episode_tmdb_id, episode_name, still_path, runtime_minutes, watched, watched_on, watched_at, exclude_from_calendar, created_at, updated_at'
          )
          .single();

        if (upsertErr) {
          if (upsertErr.code === '42P01' || upsertErr.code === 'PGRST205') {
            setMissingTables(true);
          }
          throw upsertErr;
        }

        const saved = data as EpisodeProgressRecord;
        mutationVersionRef.current += 1;
        commitEpisodes((prev) => {
          const idx = prev.findIndex(
            (e) =>
              e.series_tmdb_id === saved.series_tmdb_id &&
              e.season_number === saved.season_number &&
              e.episode_number === saved.episode_number
          );
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = saved;
            return next;
          }
          return [saved, ...prev];
        });
        recordLastUpdated(saved.updated_at);
        return { data: saved, error: null };
      } catch (err) {
        console.error('[WATCH AS][Tracker] Episode Upsert Failed:', err);
        return { error: formatTrackerError(err, 'Could Not Save Episode Progress.') };
      }
    },
    [user, commitEpisodes, recordLastUpdated]
  );

  const bulkMarkSeasonWatched = useCallback(
    async (episodesList: UpsertEpisodeParams[]): Promise<ActionResult> => {
      if (!supabase || !user) return { error: 'Please Sign In To Track Episodes.' };
      if (episodesList.length === 0) return { error: null };

      const today = getTodayIstIso();
      const nowIso = new Date().toISOString();

      const liveEpMap = new Map(
        episodesRef.current.map((e) => [
          episodeKey(e.series_tmdb_id, e.season_number, e.episode_number),
          e,
        ])
      );

      const rows = episodesList.map((params) => {
        const existing = liveEpMap.get(
          episodeKey(params.series_tmdb_id, params.season_number, params.episode_number)
        );
        return {
          user_id: user.id,
          series_tmdb_id: params.series_tmdb_id,
          series_title: params.series_title.trim().slice(0, 200),
          series_poster_path: params.series_poster_path,
          season_number: params.season_number,
          episode_number: params.episode_number,
          episode_tmdb_id: params.episode_tmdb_id,
          episode_name: params.episode_name.trim().slice(0, 200),
          still_path: params.still_path,
          runtime_minutes:
            typeof params.runtime_minutes === 'number' && params.runtime_minutes >= 0
              ? Math.round(params.runtime_minutes)
              : null,
          watched: params.watched,
          watched_on: params.watched ? existing?.watched_on || params.watched_on || today : null,
          watched_at: params.watched ? existing?.watched_at || nowIso : null,
          exclude_from_calendar:
            params.exclude_from_calendar ?? existing?.exclude_from_calendar ?? false,
        };
      });

      try {
        const savedRows: EpisodeProgressRecord[] = [];
        for (let i = 0; i < rows.length; i += 100) {
          const batch = rows.slice(i, i + 100);
          const { data, error: upsertErr } = await supabase
            .from('episode_progress')
            .upsert(batch, {
              onConflict: 'user_id,series_tmdb_id,season_number,episode_number',
            })
            .select(
              'id, user_id, series_tmdb_id, series_title, series_poster_path, season_number, episode_number, episode_tmdb_id, episode_name, still_path, runtime_minutes, watched, watched_on, watched_at, exclude_from_calendar, created_at, updated_at'
            );

          if (upsertErr) {
            if (upsertErr.code === '42P01' || upsertErr.code === 'PGRST205') {
              setMissingTables(true);
            }
            throw upsertErr;
          }
          savedRows.push(...((data || []) as EpisodeProgressRecord[]));
        }

        mutationVersionRef.current += 1;
        commitEpisodes((prev) => {
          const map = new Map(
            prev.map((e) => [
              episodeKey(e.series_tmdb_id, e.season_number, e.episode_number),
              e,
            ])
          );
          for (const s of savedRows) {
            map.set(episodeKey(s.series_tmdb_id, s.season_number, s.episode_number), s);
          }
          return Array.from(map.values());
        });
        recordLastUpdated(nowIso);
        return { error: null };
      } catch (err) {
        return { error: formatTrackerError(err, 'Could Not Update Season Episodes.') };
      }
    },
    [user, commitEpisodes, recordLastUpdated]
  );

  const toggleEpisodeCalendarExclusion = useCallback(
    async (
      params: UpsertEpisodeParams,
      excludeFromCalendar: boolean
    ): Promise<ActionResult<EpisodeProgressRecord>> => {
      const existing = episodesRef.current.find(
        (e) =>
          e.series_tmdb_id === params.series_tmdb_id &&
          e.season_number === params.season_number &&
          e.episode_number === params.episode_number
      );
      return upsertEpisodeProgress({
        ...params,
        watched: existing?.watched ?? params.watched,
        watched_on: existing?.watched_on ?? params.watched_on ?? null,
        exclude_from_calendar: excludeFromCalendar,
      });
    },
    [episodeMap, upsertEpisodeProgress]
  );

  const updateEpisodeWatchedDate = useCallback(
    async (
      seriesId: number,
      seasonNumber: number,
      episodeNumber: number,
      watchedOn: string
    ): Promise<ActionResult<EpisodeProgressRecord>> => {
      const existing = episodeMap.get(episodeKey(seriesId, seasonNumber, episodeNumber));
      if (!existing) return { error: 'Episode Record Not Found.' };
      return upsertEpisodeProgress({
        series_tmdb_id: existing.series_tmdb_id,
        series_title: existing.series_title,
        series_poster_path: existing.series_poster_path,
        season_number: existing.season_number,
        episode_number: existing.episode_number,
        episode_tmdb_id: existing.episode_tmdb_id,
        episode_name: existing.episode_name,
        still_path: existing.still_path,
        runtime_minutes: existing.runtime_minutes,
        watched: existing.watched,
        watched_on: watchedOn || null,
        exclude_from_calendar: existing.exclude_from_calendar,
      });
    },
    [episodeMap, upsertEpisodeProgress]
  );

  const upsertMediaLog = useCallback(
    async (
      params: UpsertMediaLogParams
    ): Promise<ActionResult<MovieWatchLogRecord>> => {
      if (!supabase || !user) {
        return { error: 'Please Sign In To Save Calendar Settings.' };
      }

      const existing = mediaLogMap.get(mediaLogKey(params.media_type, params.tmdb_id));
      let runtime = params.runtime_minutes ?? existing?.runtime_minutes ?? null;

      // Best-effort runtime fetch for movies so Watch Calendar shows accurate movie runtime
      if (runtime === null && params.media_type === 'movie' && isTmdbConfigured) {
        try {
          const meta = await fetchMediaDetailedMetadata(params.tmdb_id, 'movie');
          if (meta.runtime && meta.runtime > 0) runtime = meta.runtime;
        } catch {
          // Leave null gracefully
        }
      }

      const watchedOn =
        params.watched_on !== undefined
          ? params.watched_on
          : existing?.watched_on ??
            (params.recordTodayIfMissing ? getTodayIstIso() : null);

      const excludeFromCalendar =
        params.exclude_from_calendar !== undefined
          ? params.exclude_from_calendar
          : existing?.exclude_from_calendar ?? false;

      const payload = {
        user_id: user.id,
        tmdb_id: params.tmdb_id,
        media_type: params.media_type,
        title: params.title.trim().slice(0, 200),
        poster_path: params.poster_path,
        release_date: params.release_date,
        runtime_minutes:
          typeof runtime === 'number' && runtime >= 0 ? Math.round(runtime) : null,
        watched_on: watchedOn,
        watched_at: watchedOn ? existing?.watched_at || new Date().toISOString() : null,
        exclude_from_calendar: excludeFromCalendar,
      };

      try {
        const { data, error: upsertErr } = await supabase
          .from('movie_watch_logs')
          .upsert(payload, { onConflict: 'user_id,tmdb_id,media_type' })
          .select(
            'id, user_id, tmdb_id, media_type, title, poster_path, release_date, runtime_minutes, watched_on, watched_at, exclude_from_calendar, created_at, updated_at'
          )
          .single();

        if (upsertErr) {
          if (upsertErr.code === '42P01' || upsertErr.code === 'PGRST205') {
            setMissingTables(true);
          }
          throw upsertErr;
        }

        const saved = data as MovieWatchLogRecord;
        mutationVersionRef.current += 1;
        commitMediaLogs((prev) => {
          const idx = prev.findIndex(
            (l) => l.tmdb_id === saved.tmdb_id && l.media_type === saved.media_type
          );
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = saved;
            return next;
          }
          return [saved, ...prev];
        });
        recordLastUpdated(saved.updated_at);
        return { data: saved, error: null };
      } catch (err) {
        console.error('[WATCH AS][Tracker] Media Log Upsert Failed:', err);
        return { error: formatTrackerError(err, 'Could Not Save Calendar Setting.') };
      }
    },
    [user, mediaLogMap, commitMediaLogs, recordLastUpdated]
  );

  // ONLY toggles calendar inclusion — NEVER marks an item as watched or deletes watch history!
  // For TV series, updates BOTH movie_watch_logs AND all episode_progress rows atomically (with fallback).
  const toggleMediaCalendarExclusion = useCallback(
    async (
      params: Omit<UpsertMediaLogParams, 'watched_on' | 'exclude_from_calendar'>,
      excludeFromCalendar: boolean
    ): Promise<ActionResult<MovieWatchLogRecord>> => {
      if (!supabase || !user) {
        return { error: 'Please Sign In To Save Calendar Settings.' };
      }

      const existing = mediaLogMap.get(mediaLogKey(params.media_type, params.tmdb_id));

      if (params.media_type === 'tv') {
        try {
          const { error: rpcErr } = await supabase.rpc('set_series_calendar_visibility', {
            p_series_tmdb_id: params.tmdb_id,
            p_exclude: excludeFromCalendar,
            p_title: params.title,
            p_poster_path: params.poster_path,
            p_release_date: params.release_date,
          });

          if (!rpcErr) {
            const nowIso = new Date().toISOString();
            const savedRecord: MovieWatchLogRecord = existing
              ? { ...existing, exclude_from_calendar: excludeFromCalendar, updated_at: nowIso }
              : {
                  id: `local-tv-${params.tmdb_id}`,
                  user_id: user.id,
                  tmdb_id: params.tmdb_id,
                  media_type: 'tv',
                  title: params.title,
                  poster_path: params.poster_path,
                  release_date: params.release_date,
                  runtime_minutes: params.runtime_minutes ?? null,
                  watched_on: null,
                  watched_at: null,
                  exclude_from_calendar: excludeFromCalendar,
                  created_at: nowIso,
                  updated_at: nowIso,
                };

            mutationVersionRef.current += 1;
            commitMediaLogs((prev) => {
              const idx = prev.findIndex(
                (l) => l.tmdb_id === params.tmdb_id && l.media_type === 'tv'
              );
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = { ...next[idx], exclude_from_calendar: excludeFromCalendar, updated_at: nowIso };
                return next;
              }
              return [savedRecord, ...prev];
            });
            commitEpisodes((prev) =>
              prev.map((ep) =>
                ep.series_tmdb_id === params.tmdb_id
                  ? { ...ep, exclude_from_calendar: excludeFromCalendar, updated_at: nowIso }
                  : ep
              )
            );
            recordLastUpdated(nowIso);
            return { data: savedRecord, error: null };
          }
          // Fall through to PostgREST paired update when RPC migration 008 is not yet applied
          const isMissingFn =
            rpcErr.code === '42883' ||
            rpcErr.code === 'PGRST202' ||
            /could not find the function|does not exist/i.test(rpcErr.message || '');
          if (!isMissingFn) {
            throw rpcErr;
          }
        } catch (err) {
          console.error('[WATCH AS][Tracker] Series Calendar RPC Failed:', err);
          return {
            error: formatTrackerError(err, 'Could Not Update Series Calendar Visibility.'),
          };
        }

        // Safe paired PostgREST fallback (preserves watched, watched_on, watched_at!)
        const logRes = await upsertMediaLog({
          ...params,
          watched_on: existing?.watched_on ?? null,
          exclude_from_calendar: excludeFromCalendar,
        });
        if (logRes.error) return logRes;

        try {
          const { error: epUpdErr } = await supabase
            .from('episode_progress')
            .update({ exclude_from_calendar: excludeFromCalendar })
            .eq('user_id', user.id)
            .eq('series_tmdb_id', params.tmdb_id);
          if (epUpdErr) throw epUpdErr;

          mutationVersionRef.current += 1;
          commitEpisodes((prev) =>
            prev.map((ep) =>
              ep.series_tmdb_id === params.tmdb_id
                ? { ...ep, exclude_from_calendar: excludeFromCalendar }
                : ep
            )
          );
        } catch (err) {
          console.error('[WATCH AS][Tracker] Series Episode Visibility Sync Failed:', err);
          return {
            data: logRes.data,
            error: formatTrackerError(
              err,
              'Updated Series Setting, But Could Not Sync Episode Calendar Visibility.'
            ),
          };
        }

        return logRes;
      }

      return upsertMediaLog({
        ...params,
        watched_on: existing?.watched_on ?? null,
        exclude_from_calendar: excludeFromCalendar,
      });
    },
    [user, mediaLogMap, upsertMediaLog, recordLastUpdated, commitEpisodes, commitMediaLogs]
  );

  const updateMediaWatchedDate = useCallback(
    async (
      tmdbId: number,
      mediaType: MediaType,
      watchedOn: string
    ): Promise<ActionResult<MovieWatchLogRecord>> => {
      const existing = mediaLogMap.get(mediaLogKey(mediaType, tmdbId));
      if (!existing) return { error: 'Watch Log Not Found.' };
      return upsertMediaLog({
        tmdb_id: existing.tmdb_id,
        media_type: existing.media_type,
        title: existing.title,
        poster_path: existing.poster_path,
        release_date: existing.release_date,
        runtime_minutes: existing.runtime_minutes,
        watched_on: watchedOn || null,
        exclude_from_calendar: existing.exclude_from_calendar,
      });
    },
    [mediaLogMap, upsertMediaLog]
  );

  const markAllSeriesEpisodesWatched = useCallback(
    async (
      seriesId: number,
      seriesTitle: string,
      seriesPosterPath: string | null,
      watchedDate?: string,
      defaultExcludeFromCalendar = false
    ): Promise<ActionResult<{ markedCount: number; totalSeasons: number; failedSeasons: number[] }>> => {
      if (!supabase || !user) return { error: 'Please Sign In To Track Episodes.' };
      if (!isTmdbConfigured) return { error: 'TMDB Proxy Is Not Configured.' };

      const bulkDate = watchedDate || getTodayIstIso();
      const nowIso = new Date().toISOString();

      try {
        const { seasons } = await fetchTvSeasonsList(seriesId);
        const regularSeasons = seasons.filter((s) => s.season_number > 0);
        if (regularSeasons.length === 0) {
          return { data: { markedCount: 0, totalSeasons: 0, failedSeasons: [] }, error: null };
        }

        const allRows: Array<{
          user_id: string;
          series_tmdb_id: number;
          series_title: string;
          series_poster_path: string | null;
          season_number: number;
          episode_number: number;
          episode_tmdb_id: number | null;
          episode_name: string;
          still_path: string | null;
          runtime_minutes: number | null;
          watched: boolean;
          watched_on: string;
          watched_at: string;
          exclude_from_calendar: boolean;
        }> = [];
        const failedSeasons: number[] = [];

        const liveEpMap = new Map(
          episodesRef.current.map((e) => [
            episodeKey(e.series_tmdb_id, e.season_number, e.episode_number),
            e,
          ])
        );

        const pushSeasonEpisodes = (season: Awaited<ReturnType<typeof fetchTvSeasonDetails>>) => {
          for (const ep of season.episodes) {
            const existing = liveEpMap.get(
              episodeKey(seriesId, season.season_number, ep.episode_number)
            );
            // Preserve individual watch dates & timestamps for episodes that were ALREADY watched!
            const preservedWatchedOn =
              existing?.watched && existing.watched_on
                ? existing.watched_on
                : bulkDate;
            const preservedWatchedAt =
              existing?.watched && existing.watched_at
                ? existing.watched_at
                : nowIso;
            // Respect series-level hide-from-calendar preference for new rows, and keep existing setting
            const preservedExclude =
              existing !== undefined
                ? existing.exclude_from_calendar
                : defaultExcludeFromCalendar;

            allRows.push({
              user_id: user.id,
              series_tmdb_id: seriesId,
              series_title: seriesTitle.trim().slice(0, 200),
              series_poster_path: seriesPosterPath,
              season_number: season.season_number,
              episode_number: ep.episode_number,
              episode_tmdb_id: ep.id,
              episode_name: ep.name.trim().slice(0, 200),
              still_path: ep.still_path,
              runtime_minutes:
                typeof ep.runtime === 'number' && ep.runtime >= 0
                  ? Math.round(ep.runtime)
                  : null,
              watched: true,
              watched_on: preservedWatchedOn,
              watched_at: preservedWatchedAt,
              exclude_from_calendar: preservedExclude,
            });
          }
        };

        const CONCURRENCY = 3;
        for (let i = 0; i < regularSeasons.length; i += CONCURRENCY) {
          const chunk = regularSeasons.slice(i, i + CONCURRENCY);
          const settled = await Promise.allSettled(
            chunk.map((s) => fetchTvSeasonDetails(seriesId, s.season_number))
          );

          for (let j = 0; j < settled.length; j += 1) {
            const res = settled[j];
            const seasonMeta = chunk[j];
            if (res.status === 'fulfilled') {
              pushSeasonEpisodes(res.value);
            } else {
              // Retry once before marking the season as failed
              try {
                const retry = await fetchTvSeasonDetails(seriesId, seasonMeta.season_number);
                pushSeasonEpisodes(retry);
              } catch {
                failedSeasons.push(seasonMeta.season_number);
              }
            }
          }
        }

        if (allRows.length === 0) {
          return {
            data: { markedCount: 0, totalSeasons: regularSeasons.length, failedSeasons },
            error:
              failedSeasons.length > 0
                ? `Could Not Load Season Data From TMDB (Seasons: ${failedSeasons.join(', ')}).`
                : null,
          };
        }

        // Upsert in chunks of 100 to avoid oversized payloads on long-running series
        const savedRows: EpisodeProgressRecord[] = [];
        for (let i = 0; i < allRows.length; i += 100) {
          const batch = allRows.slice(i, i + 100);
          const { data, error: upsertErr } = await supabase
            .from('episode_progress')
            .upsert(batch, {
              onConflict: 'user_id,series_tmdb_id,season_number,episode_number',
            })
            .select(
              'id, user_id, series_tmdb_id, series_title, series_poster_path, season_number, episode_number, episode_tmdb_id, episode_name, still_path, runtime_minutes, watched, watched_on, watched_at, exclude_from_calendar, created_at, updated_at'
            );
          if (upsertErr) {
            if (upsertErr.code === '42P01' || upsertErr.code === 'PGRST205') {
              setMissingTables(true);
            }
            throw upsertErr;
          }
          savedRows.push(...((data || []) as EpisodeProgressRecord[]));
        }

        mutationVersionRef.current += 1;
        commitEpisodes((prev) => {
          const map = new Map(
            prev.map((e) => [
              episodeKey(e.series_tmdb_id, e.season_number, e.episode_number),
              e,
            ])
          );
          for (const s of savedRows) {
            map.set(episodeKey(s.series_tmdb_id, s.season_number, s.episode_number), s);
          }
          return Array.from(map.values());
        });
        recordLastUpdated(nowIso);
        return {
          data: {
            markedCount: savedRows.length,
            totalSeasons: regularSeasons.length,
            failedSeasons,
          },
          error:
            failedSeasons.length > 0
              ? `Marked ${savedRows.length} Episodes, But Season ${failedSeasons.join(', ')} Could Not Be Loaded From TMDB.`
              : null,
        };
      } catch (err) {
        console.error('[WATCH AS][Tracker] Bulk Series Mark Failed:', err);
        return {
          error: formatTrackerError(err, 'Could Not Mark All Episodes As Watched.'),
        };
      }
    },
    [user, commitEpisodes, recordLastUpdated]
  );

  const clearSeriesEpisodesWatched = useCallback(
    async (seriesId: number): Promise<ActionResult> => {
      if (!supabase || !user) return { error: 'Please Sign In To Track Episodes.' };

      const hasAnyRow = episodesRef.current.some((e) => e.series_tmdb_id === seriesId);
      if (!loading && !hasAnyRow) return { error: null };

      try {
        // Set watched=false while strictly preserving each episode's exclude_from_calendar preference
        const { error: updErr } = await supabase
          .from('episode_progress')
          .update({ watched: false, watched_on: null, watched_at: null })
          .eq('user_id', user.id)
          .eq('series_tmdb_id', seriesId);

        if (updErr) throw updErr;

        mutationVersionRef.current += 1;
        commitEpisodes((prev) =>
          prev.map((e) =>
            e.series_tmdb_id === seriesId
              ? { ...e, watched: false, watched_on: null, watched_at: null }
              : e
          )
        );
        recordLastUpdated();
        return { error: null };
      } catch (err) {
        return { error: formatTrackerError(err, 'Could Not Reset Series Episodes.') };
      }
    },
    [user, loading, commitEpisodes, recordLastUpdated]
  );

  // Updates watched_on on all currently watched episodes of a series (preserves exclude_from_calendar)
  const updateSeriesWatchedDate = useCallback(
    async (seriesId: number, watchedOn: string): Promise<ActionResult> => {
      if (!supabase || !user) return { error: 'Please Sign In To Update Watch Dates.' };
      if (!watchedOn) return { error: 'Please Select A Valid Date.' };
      const hasWatched = episodesRef.current.some(
        (e) => e.series_tmdb_id === seriesId && e.watched
      );
      if (!hasWatched) return { error: null };

      try {
        const { error: updErr } = await supabase
          .from('episode_progress')
          .update({ watched_on: watchedOn })
          .eq('user_id', user.id)
          .eq('series_tmdb_id', seriesId)
          .eq('watched', true);

        if (updErr) {
          if (updErr.code === '42P01' || updErr.code === 'PGRST205') {
            setMissingTables(true);
          }
          throw updErr;
        }

        mutationVersionRef.current += 1;
        commitEpisodes((prev) =>
          prev.map((e) =>
            e.series_tmdb_id === seriesId && e.watched
              ? { ...e, watched_on: watchedOn }
              : e
          )
        );
        recordLastUpdated();
        return { error: null };
      } catch (err) {
        return {
          error: formatTrackerError(err, 'Could Not Update Series Watch Date.'),
        };
      }
    },
    [user, commitEpisodes, recordLastUpdated]
  );

  const removeMediaWatchedDate = useCallback(
    async (tmdbId: number, mediaType: MediaType): Promise<ActionResult> => {
      if (!supabase || !user) return { error: 'Not Signed In.' };
      const existing = mediaLogMap.get(mediaLogKey(mediaType, tmdbId));
      if (!existing) return { error: null };
      const res = await upsertMediaLog({
        tmdb_id: existing.tmdb_id,
        media_type: existing.media_type,
        title: existing.title,
        poster_path: existing.poster_path,
        release_date: existing.release_date,
        runtime_minutes: existing.runtime_minutes,
        watched_on: null,
        exclude_from_calendar: existing.exclude_from_calendar,
      });
      return { error: res.error };
    },
    [user, mediaLogMap, upsertMediaLog]
  );

  const addManualWatchEntry = useCallback(
    async (
      input: ManualWatchEntryInput
    ): Promise<ActionResult<ManualWatchEntry>> => {
      if (!supabase || !user) {
        return { error: 'Please Sign In To Add Manual Watch Entries.' };
      }
      const cleanDate = input.watched_on?.slice(0, 10) || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
        return { error: 'Please Select A Valid Watch Date.' };
      }

      const isTv = input.media_type === 'tv';
      if (isTv) {
        if (
          typeof input.season_number !== 'number' ||
          input.season_number < 0 ||
          typeof input.episode_number !== 'number' ||
          input.episode_number < 1
        ) {
          return { error: 'Please Select Both A Season And An Episode.' };
        }
      }

      // Guard against duplicate manual entry on the exact same date
      const duplicateManual = manualEntriesRef.current.find((entry) => {
        if (
          entry.media_type !== input.media_type ||
          entry.tmdb_id !== input.tmdb_id ||
          entry.watched_on.slice(0, 10) !== cleanDate
        ) {
          return false;
        }
        if (isTv) {
          return (
            entry.season_number === input.season_number &&
            entry.episode_number === input.episode_number
          );
        }
        return true;
      });

      if (duplicateManual) {
        return {
          error: isTv
            ? 'This Episode Is Already Manually Logged For That Date.'
            : 'This Movie Is Already Manually Logged For That Date.',
        };
      }

      // Best-effort runtime lookup for movies when not supplied
      let runtime =
        typeof input.runtime_minutes === 'number' && input.runtime_minutes >= 0
          ? Math.round(input.runtime_minutes)
          : null;
      if (runtime === null && !isTv && isTmdbConfigured) {
        try {
          const meta = await fetchMediaDetailedMetadata(input.tmdb_id, 'movie');
          if (meta.runtime && meta.runtime > 0) runtime = meta.runtime;
        } catch {
          // Leave null gracefully
        }
      }

      const payload = {
        user_id: user.id,
        media_type: input.media_type,
        tmdb_id: input.tmdb_id,
        title: input.title.trim().slice(0, 200),
        poster_path: input.poster_path,
        release_date: input.release_date,
        season_number: isTv ? input.season_number! : null,
        episode_number: isTv ? input.episode_number! : null,
        episode_tmdb_id: isTv ? input.episode_tmdb_id ?? null : null,
        episode_name: isTv ? (input.episode_name || '').trim().slice(0, 200) : '',
        still_path: isTv ? input.still_path ?? null : null,
        runtime_minutes: runtime,
        watched_on: cleanDate,
        watched_at: new Date().toISOString(),
        exclude_from_calendar: false,
        entry_source: 'manual' as const,
      };

      try {
        const { data, error: insErr } = await supabase
          .from('manual_watch_entries')
          .insert(payload)
          .select(
            'id, user_id, media_type, tmdb_id, title, poster_path, release_date, season_number, episode_number, episode_tmdb_id, episode_name, still_path, runtime_minutes, watched_on, watched_at, exclude_from_calendar, entry_source, created_at, updated_at'
          )
          .single();

        if (insErr) {
          if (insErr.code === '42P01' || insErr.code === 'PGRST205') {
            setManualMissingTable(true);
            return {
              error:
                'Manual Watch Table Missing: Run supabase/migrations/009_manual_watch_entries.sql In Your Supabase SQL Editor.',
            };
          }
          if (insErr.code === '23505') {
            return {
              error: isTv
                ? 'This Episode Is Already Manually Logged For That Date.'
                : 'This Movie Is Already Manually Logged For That Date.',
            };
          }
          throw insErr;
        }

        const saved = data as ManualWatchEntry;
        mutationVersionRef.current += 1;
        manualMutationVersionRef.current += 1;
        commitManualEntries((prev) => [saved, ...prev]);
        recordLastUpdated(saved.updated_at);
        return { data: saved, error: null };
      } catch (err) {
        console.error('[WATCH AS][Tracker] Manual Entry Insert Failed:', err);
        return { error: formatTrackerError(err, 'Could Not Save Manual Watch Entry.') };
      }
    },
    [user, commitManualEntries, recordLastUpdated]
  );

  const addManualWatchEntries = useCallback(
    async (
      inputs: ManualWatchEntryInput[]
    ): Promise<ActionResult<{ inserted: ManualWatchEntry[]; skippedCount: number }>> => {
      if (!supabase || !user) {
        return { error: 'Please Sign In To Add Manual Watch Entries.' };
      }
      if (inputs.length === 0) {
        return { error: 'Please Select At Least One Episode To Add.' };
      }

      const nowIso = new Date().toISOString();
      const seenKeys = new Set<string>();
      const existingKeys = new Set<string>();

      for (const entry of manualEntriesRef.current) {
        const d = entry.watched_on.slice(0, 10);
        const key =
          entry.media_type === 'tv'
            ? `tv:${entry.tmdb_id}:${entry.season_number}:${entry.episode_number}:${d}`
            : `movie:${entry.tmdb_id}:${d}`;
        existingKeys.add(key);
      }

      const payloads: Array<{
        user_id: string;
        media_type: MediaType;
        tmdb_id: number;
        title: string;
        poster_path: string | null;
        release_date: string | null;
        season_number: number | null;
        episode_number: number | null;
        episode_tmdb_id: number | null;
        episode_name: string;
        still_path: string | null;
        runtime_minutes: number | null;
        watched_on: string;
        watched_at: string;
        exclude_from_calendar: boolean;
        entry_source: 'manual';
      }> = [];
      let skippedCount = 0;

      for (const input of inputs) {
        const cleanDate = input.watched_on?.slice(0, 10) || '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
          return { error: 'Please Select A Valid Watch Date.' };
        }
        const isTv = input.media_type === 'tv';
        if (
          isTv &&
          (typeof input.season_number !== 'number' ||
            input.season_number < 0 ||
            typeof input.episode_number !== 'number' ||
            input.episode_number < 1)
        ) {
          return { error: 'Please Select Valid Season And Episode Numbers.' };
        }

        const key = isTv
          ? `tv:${input.tmdb_id}:${input.season_number}:${input.episode_number}:${cleanDate}`
          : `movie:${input.tmdb_id}:${cleanDate}`;

        if (existingKeys.has(key) || seenKeys.has(key)) {
          skippedCount += 1;
          continue;
        }
        seenKeys.add(key);

        const runtime =
          typeof input.runtime_minutes === 'number' && input.runtime_minutes >= 0
            ? Math.round(input.runtime_minutes)
            : null;

        payloads.push({
          user_id: user.id,
          media_type: input.media_type,
          tmdb_id: input.tmdb_id,
          title: input.title.trim().slice(0, 200),
          poster_path: input.poster_path,
          release_date: input.release_date,
          season_number: isTv ? input.season_number! : null,
          episode_number: isTv ? input.episode_number! : null,
          episode_tmdb_id: isTv ? input.episode_tmdb_id ?? null : null,
          episode_name: isTv ? (input.episode_name || '').trim().slice(0, 200) : '',
          still_path: isTv ? input.still_path ?? null : null,
          runtime_minutes: runtime,
          watched_on: cleanDate,
          watched_at: nowIso,
          exclude_from_calendar: false,
          entry_source: 'manual',
        });
      }

      if (payloads.length === 0) {
        return {
          error:
            inputs.length === 1
              ? 'This Episode Is Already Manually Logged For That Date.'
              : 'All Selected Episodes Are Already Logged For That Date.',
        };
      }

      try {
        const { data, error: insErr } = await supabase
          .from('manual_watch_entries')
          .insert(payloads)
          .select(
            'id, user_id, media_type, tmdb_id, title, poster_path, release_date, season_number, episode_number, episode_tmdb_id, episode_name, still_path, runtime_minutes, watched_on, watched_at, exclude_from_calendar, entry_source, created_at, updated_at'
          );

        if (insErr) {
          if (insErr.code === '42P01' || insErr.code === 'PGRST205') {
            setManualMissingTable(true);
            return {
              error:
                'Manual Watch Table Missing: Run supabase/migrations/009_manual_watch_entries.sql In Your Supabase SQL Editor.',
            };
          }
          if (insErr.code === '23505') {
            return {
              error: 'One Or More Selected Episodes Are Already Logged For That Date.',
            };
          }
          throw insErr;
        }

        const savedRows = (data || []) as ManualWatchEntry[];
        if (savedRows.length > 0) {
          mutationVersionRef.current += 1;
          manualMutationVersionRef.current += 1;
          commitManualEntries((prev) => {
            const byId = new Map<string, ManualWatchEntry>();
            for (const row of savedRows) byId.set(row.id, row);
            for (const row of prev) if (!byId.has(row.id)) byId.set(row.id, row);
            return Array.from(byId.values());
          });
          recordLastUpdated(savedRows[0].updated_at);
        }
        return { data: { inserted: savedRows, skippedCount }, error: null };
      } catch (err) {
        console.error('[WATCH AS][Tracker] Batch Manual Entry Insert Failed:', err);
        return {
          error: formatTrackerError(err, 'Could Not Save Selected Episodes.'),
        };
      }
    },
    [user, commitManualEntries, recordLastUpdated]
  );

  const updateManualWatchDate = useCallback(
    async (
      id: string,
      watchedOn: string
    ): Promise<ActionResult<ManualWatchEntry>> => {
      if (!supabase || !user) {
        return { error: 'Please Sign In To Update Watch Dates.' };
      }
      const cleanDate = watchedOn.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
        return { error: 'Please Select A Valid Watch Date.' };
      }

      const existing = manualEntriesRef.current.find((e) => e.id === id);
      if (!existing) return { error: 'Manual Entry Not Found.' };

      const duplicate = manualEntriesRef.current.find((e) => {
        if (e.id === id) return false;
        if (
          e.media_type !== existing.media_type ||
          e.tmdb_id !== existing.tmdb_id ||
          e.watched_on.slice(0, 10) !== cleanDate
        ) {
          return false;
        }
        if (existing.media_type === 'tv') {
          return (
            e.season_number === existing.season_number &&
            e.episode_number === existing.episode_number
          );
        }
        return true;
      });

      if (duplicate) {
        return { error: 'An Identical Entry Already Exists On That Date.' };
      }

      try {
        const { data, error: updErr } = await supabase
          .from('manual_watch_entries')
          .update({ watched_on: cleanDate })
          .eq('id', id)
          .eq('user_id', user.id)
          .select(
            'id, user_id, media_type, tmdb_id, title, poster_path, release_date, season_number, episode_number, episode_tmdb_id, episode_name, still_path, runtime_minutes, watched_on, watched_at, exclude_from_calendar, entry_source, created_at, updated_at'
          )
          .single();

        if (updErr) {
          if (updErr.code === '23505') {
            return { error: 'An Identical Entry Already Exists On That Date.' };
          }
          throw updErr;
        }

        const saved = data as ManualWatchEntry;
        mutationVersionRef.current += 1;
        manualMutationVersionRef.current += 1;
        commitManualEntries((prev) => prev.map((e) => (e.id === saved.id ? saved : e)));
        recordLastUpdated(saved.updated_at);
        return { data: saved, error: null };
      } catch (err) {
        console.error('[WATCH AS][Tracker] Manual Date Update Failed:', err);
        return { error: formatTrackerError(err, 'Could Not Update Watch Date.') };
      }
    },
    [user, commitManualEntries, recordLastUpdated]
  );

  const toggleManualCalendarExclusion = useCallback(
    async (
      id: string,
      excludeFromCalendar: boolean
    ): Promise<ActionResult<ManualWatchEntry>> => {
      if (!supabase || !user) {
        return { error: 'Please Sign In To Save Calendar Settings.' };
      }

      try {
        const { data, error: updErr } = await supabase
          .from('manual_watch_entries')
          .update({ exclude_from_calendar: excludeFromCalendar })
          .eq('id', id)
          .eq('user_id', user.id)
          .select(
            'id, user_id, media_type, tmdb_id, title, poster_path, release_date, season_number, episode_number, episode_tmdb_id, episode_name, still_path, runtime_minutes, watched_on, watched_at, exclude_from_calendar, entry_source, created_at, updated_at'
          )
          .single();

        if (updErr) throw updErr;

        const saved = data as ManualWatchEntry;
        mutationVersionRef.current += 1;
        manualMutationVersionRef.current += 1;
        commitManualEntries((prev) => prev.map((e) => (e.id === saved.id ? saved : e)));
        recordLastUpdated(saved.updated_at);
        return { data: saved, error: null };
      } catch (err) {
        console.error('[WATCH AS][Tracker] Manual Visibility Toggle Failed:', err);
        return { error: formatTrackerError(err, 'Could Not Update Calendar Visibility.') };
      }
    },
    [user, commitManualEntries, recordLastUpdated]
  );

  const deleteManualWatchEntry = useCallback(
    async (id: string): Promise<ActionResult> => {
      if (!supabase || !user) {
        return { error: 'Please Sign In To Delete Manual Entries.' };
      }

      try {
        const { error: delErr } = await supabase
          .from('manual_watch_entries')
          .delete()
          .eq('id', id)
          .eq('user_id', user.id);

        if (delErr) throw delErr;

        mutationVersionRef.current += 1;
        manualMutationVersionRef.current += 1;
        deletedManualIdsRef.current.add(id);
        commitManualEntries((prev) => prev.filter((e) => e.id !== id));
        recordLastUpdated();
        return { error: null };
      } catch (err) {
        console.error('[WATCH AS][Tracker] Manual Delete Failed:', err);
        return { error: formatTrackerError(err, 'Could Not Delete Manual Entry.') };
      }
    },
    [user, commitManualEntries, recordLastUpdated]
  );

  const value = useMemo<TrackerContextValue>(
    () => ({
      episodes,
      mediaLogs,
      manualEntries,
      loading,
      hydrated,
      error,
      missingTables,
      manualMissingTable,
      refreshTracker,
      getEpisodeRecord,
      getSeriesEpisodeStats,
      getMediaLog,
      upsertEpisodeProgress,
      bulkMarkSeasonWatched,
      markAllSeriesEpisodesWatched,
      clearSeriesEpisodesWatched,
      updateSeriesWatchedDate,
      toggleEpisodeCalendarExclusion,
      updateEpisodeWatchedDate,
      upsertMediaLog,
      toggleMediaCalendarExclusion,
      updateMediaWatchedDate,
      removeMediaWatchedDate,
      addManualWatchEntry,
      addManualWatchEntries,
      updateManualWatchDate,
      toggleManualCalendarExclusion,
      deleteManualWatchEntry,
    }),
    [
      episodes,
      mediaLogs,
      manualEntries,
      loading,
      hydrated,
      error,
      missingTables,
      manualMissingTable,
      refreshTracker,
      getEpisodeRecord,
      getSeriesEpisodeStats,
      getMediaLog,
      upsertEpisodeProgress,
      bulkMarkSeasonWatched,
      markAllSeriesEpisodesWatched,
      clearSeriesEpisodesWatched,
      updateSeriesWatchedDate,
      toggleEpisodeCalendarExclusion,
      updateEpisodeWatchedDate,
      upsertMediaLog,
      toggleMediaCalendarExclusion,
      updateMediaWatchedDate,
      removeMediaWatchedDate,
      addManualWatchEntry,
      addManualWatchEntries,
      updateManualWatchDate,
      toggleManualCalendarExclusion,
      deleteManualWatchEntry,
    ]
  );

  return (
    <TrackerContext.Provider value={value}>{children}</TrackerContext.Provider>
  );
};

export function useTracker(): TrackerContextValue {
  const ctx = useContext(TrackerContext);
  if (!ctx) {
    throw new Error('useTracker must be used within TrackerProvider');
  }
  return ctx;
}
