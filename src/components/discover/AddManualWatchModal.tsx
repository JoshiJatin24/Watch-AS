import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Film,
  Layers,
  Plus,
  Search,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import type {
  ManualWatchEntryInput,
  MediaType,
  TmdbEpisodeDetail,
  TmdbMediaItem,
  TmdbSeasonDetails,
  TmdbSeasonSummary,
} from '../../types';
import {
  fetchTvSeasonDetails,
  fetchTvSeasonsList,
  getStillUrl,
  getTmdbConfigMessage,
  isTmdbConfigured,
  searchTmdbMedia,
} from '../../lib/tmdb';
import {
  formatEpisodeCode,
  formatShortCalendarDate,
  getTodayIstIso,
} from '../../lib/dateTz';
import { formatReleaseYear, toTitleCase } from '../../lib/format';
import { useTracker } from '../../context/TrackerContext';
import { usePlaylists } from '../../context/PlaylistContext';
import { PosterArtwork } from '../PosterArtwork';
import { CinemaLoader } from '../CinemaLoader';

interface AddManualWatchModalProps {
  open: boolean;
  defaultDate?: string;
  onAdded?: (watchedOn: string) => void;
  onClose: () => void;
}

function epKey(seasonNum: number, epNum: number): string {
  return `${seasonNum}:${epNum}`;
}

export const AddManualWatchModal: React.FC<AddManualWatchModalProps> = ({
  open,
  defaultDate,
  onAdded,
  onClose,
}) => {
  const { playlists, setMediaWatchedGlobal } = usePlaylists();
  const {
    episodes,
    mediaLogs,
    manualEntries,
    manualMissingTable,
    addManualWatchEntry,
    addManualWatchEntries,
    upsertMediaLog,
    bulkMarkSeasonWatched,
    toggleMediaCalendarExclusion,
  } = useTracker();

  const [mediaType, setMediaType] = useState<MediaType>('movie');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TmdbMediaItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedTitle, setSelectedTitle] = useState<TmdbMediaItem | null>(null);
  const [watchedDate, setWatchedDate] = useState<string>(defaultDate || getTodayIstIso());

  // TV Season & Multi-Season Episode Selection State
  const [seasons, setSeasons] = useState<TmdbSeasonSummary[]>([]);
  const [seasonsLoading, setSeasonsLoading] = useState(false);
  const [seasonsError, setSeasonsError] = useState<string | null>(null);
  const [activeSeasonNum, setActiveSeasonNum] = useState<number | null>(null);
  const [seasonDetailsMap, setSeasonDetailsMap] = useState<Record<number, TmdbSeasonDetails>>({});
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState<string | null>(null);
  const [selectingAllSeasons, setSelectingAllSeasons] = useState(false);

  // Persistent multi-season selection keyed as `${seasonNum}:${episodeNum}`
  const [selectedEpKeys, setSelectedEpKeys] = useState<Set<string>>(new Set());

  // If a Watchlisted series is currently hidden from Calendar, offer explicit unhide
  const [unhideHiddenSeries, setUnhideHiddenSeries] = useState(true);

  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const prevOpenRef = useRef(false);
  const seasonDetailsRef = useRef<Record<number, TmdbSeasonDetails>>({});

  useEffect(() => {
    seasonDetailsRef.current = seasonDetailsMap;
  }, [seasonDetailsMap]);

  // Reset form strictly when transitioning closed -> open
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;

    setQuery('');
    setResults([]);
    setSearchError(null);
    setSelectedTitle(null);
    setWatchedDate(
      defaultDate && /^\d{4}-\d{2}-\d{2}$/.test(defaultDate)
        ? defaultDate
        : getTodayIstIso()
    );
    setSeasons([]);
    setSeasonsError(null);
    setActiveSeasonNum(null);
    setSeasonDetailsMap({});
    seasonDetailsRef.current = {};
    setEpisodesError(null);
    setSelectingAllSeasons(false);
    setSelectedEpKeys(new Set());
    setUnhideHiddenSeries(true);
    setSubmitError(null);
    setSaving(false);

    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(focusTimer);
  }, [open, defaultDate]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  // Debounced TMDB search
  useEffect(() => {
    if (!open || selectedTitle) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      setSearching(false);
      return;
    }

    if (!isTmdbConfigured) {
      setSearchError(toTitleCase(getTmdbConfigMessage()));
      setResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await searchTmdbMedia(trimmed, mediaType, controller.signal);
        if (!controller.signal.aborted) {
          setResults(res.slice(0, 18));
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError(
            toTitleCase(err instanceof Error ? err.message : 'TMDB Search Failed.')
          );
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, mediaType, selectedTitle]);

  // Load seasons when a TV series is selected
  useEffect(() => {
    if (!open || !selectedTitle || selectedTitle.media_type !== 'tv') return;
    if (!isTmdbConfigured) {
      setSeasonsError(toTitleCase(getTmdbConfigMessage()));
      return;
    }

    const controller = new AbortController();
    setSeasonsLoading(true);
    setSeasonsError(null);
    setSeasons([]);
    setActiveSeasonNum(null);
    setSeasonDetailsMap({});
    seasonDetailsRef.current = {};
    setSelectedEpKeys(new Set());
    setEpisodesError(null);

    fetchTvSeasonsList(selectedTitle.id, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setSeasons(res.seasons);
        const firstRegular =
          res.seasons.find((s) => s.season_number > 0) || res.seasons[0];
        if (firstRegular) {
          setActiveSeasonNum(firstRegular.season_number);
        }
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setSeasonsError(
            toTitleCase(
              err instanceof Error ? err.message : 'Could Not Load Seasons From TMDB.'
            )
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setSeasonsLoading(false);
      });

    return () => controller.abort();
  }, [open, selectedTitle]);

  // Load episodes whenever active season changes
  useEffect(() => {
    if (
      !open ||
      !selectedTitle ||
      selectedTitle.media_type !== 'tv' ||
      activeSeasonNum === null
    ) {
      return;
    }
    if (seasonDetailsRef.current[activeSeasonNum]) {
      return;
    }

    const controller = new AbortController();
    const targetSeason = activeSeasonNum;
    setEpisodesLoading(true);
    setEpisodesError(null);

    fetchTvSeasonDetails(selectedTitle.id, targetSeason, controller.signal)
      .then((details) => {
        if (controller.signal.aborted) return;
        setSeasonDetailsMap((prev) => {
          const next = { ...prev, [targetSeason]: details };
          seasonDetailsRef.current = next;
          return next;
        });
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setEpisodesError(
            toTitleCase(
              err instanceof Error ? err.message : 'Could Not Load Episodes From TMDB.'
            )
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setEpisodesLoading(false);
      });

    return () => controller.abort();
  }, [open, selectedTitle, activeSeasonNum]);

  const activeEpisodes: TmdbEpisodeDetail[] = useMemo(() => {
    if (activeSeasonNum === null) return [];
    return seasonDetailsMap[activeSeasonNum]?.episodes || [];
  }, [seasonDetailsMap, activeSeasonNum]);

  // Precompute active Watchlist membership and watched status
  const {
    playlistWatchedMovies,
    playlistSeriesIds,
    allWatchlistMovieItems,
  } = useMemo(() => {
    const movies = new Set<number>();
    const series = new Set<number>();
    const movieItemsMap = new Map<number, Array<{ watched: boolean }>>();
    for (const pl of playlists) {
      for (const item of pl.items) {
        if (item.media_type === 'movie') {
          const list = movieItemsMap.get(item.tmdb_id) || [];
          list.push({ watched: item.watched });
          movieItemsMap.set(item.tmdb_id, list);
          if (item.watched) movies.add(item.tmdb_id);
        }
        if (item.media_type === 'tv') {
          series.add(item.tmdb_id);
        }
      }
    }
    return {
      playlistWatchedMovies: movies,
      playlistSeriesIds: series,
      allWatchlistMovieItems: movieItemsMap,
    };
  }, [playlists]);

  const selectedInWatchlist = useMemo(() => {
    if (!selectedTitle) return false;
    return selectedTitle.media_type === 'movie'
      ? allWatchlistMovieItems.has(selectedTitle.id)
      : playlistSeriesIds.has(selectedTitle.id);
  }, [selectedTitle, allWatchlistMovieItems, playlistSeriesIds]);

  const existingSeriesLog = useMemo(() => {
    if (!selectedTitle || selectedTitle.media_type !== 'tv') return null;
    return (
      mediaLogs.find((l) => l.media_type === 'tv' && l.tmdb_id === selectedTitle.id) || null
    );
  }, [selectedTitle, mediaLogs]);

  const seriesIsHiddenFromCalendar = Boolean(
    selectedInWatchlist && existingSeriesLog?.exclude_from_calendar
  );

  // ============================================================
  // SOURCE OF TRUTH: Existing Watched Progress (READ-ONLY)
  // Automatically recognizes already-watched episodes, seasons, and movies
  // across episode_progress, movie_watch_logs, manual_watch_entries, and Watchlists.
  // ============================================================
  const watchedEpInfoMap = useMemo(() => {
    const map = new Map<
      string,
      { dates: Set<string>; latestDate: string | null; inTracker: boolean }
    >();
    if (!selectedTitle || selectedTitle.media_type !== 'tv') return map;

    const record = (sNum: number, eNum: number, dateStr: string | null, inTracker: boolean) => {
      const k = epKey(sNum, eNum);
      const clean = dateStr ? dateStr.slice(0, 10) : null;
      const cur = map.get(k);
      if (cur) {
        if (clean) {
          cur.dates.add(clean);
          if (!cur.latestDate || clean > cur.latestDate) cur.latestDate = clean;
        }
        if (inTracker) cur.inTracker = true;
      } else {
        const dates = new Set<string>();
        if (clean) dates.add(clean);
        map.set(k, { dates, latestDate: clean, inTracker });
      }
    };

    for (const ep of episodes) {
      if (ep.series_tmdb_id === selectedTitle.id && ep.watched) {
        record(ep.season_number, ep.episode_number, ep.watched_on, true);
      }
    }

    for (const m of manualEntries) {
      if (
        m.media_type === 'tv' &&
        m.tmdb_id === selectedTitle.id &&
        m.season_number !== null &&
        m.episode_number !== null
      ) {
        record(m.season_number, m.episode_number, m.watched_on, false);
      }
    }

    return map;
  }, [selectedTitle, episodes, manualEntries]);

  // Per-season watched count & newly-selected count
  const seasonProgressMap = useMemo(() => {
    const map = new Map<number, { watchedCount: number; newlySelectedCount: number }>();
    for (const [key] of watchedEpInfoMap.entries()) {
      const sNum = Number(key.split(':')[0]);
      const cur = map.get(sNum) || { watchedCount: 0, newlySelectedCount: 0 };
      cur.watchedCount += 1;
      map.set(sNum, cur);
    }
    for (const key of selectedEpKeys) {
      const sNum = Number(key.split(':')[0]);
      const cur = map.get(sNum) || { watchedCount: 0, newlySelectedCount: 0 };
      cur.newlySelectedCount += 1;
      map.set(sNum, cur);
    }
    return map;
  }, [watchedEpInfoMap, selectedEpKeys]);

  // Movie existing watched recognition across Watchlist + movie_watch_logs + manual_watch_entries
  const movieWatchedInfo = useMemo(() => {
    if (!selectedTitle || selectedTitle.media_type !== 'movie') {
      return { isWatched: false, latestDate: null as string | null, sameDateLogged: false };
    }
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(watchedDate);
    const dates = new Set<string>();
    let isWatched = playlistWatchedMovies.has(selectedTitle.id);

    for (const log of mediaLogs) {
      if (
        log.media_type === 'movie' &&
        log.tmdb_id === selectedTitle.id &&
        log.watched_on &&
        playlistWatchedMovies.has(log.tmdb_id)
      ) {
        dates.add(log.watched_on.slice(0, 10));
        isWatched = true;
      }
    }

    for (const m of manualEntries) {
      if (m.media_type === 'movie' && m.tmdb_id === selectedTitle.id) {
        dates.add(m.watched_on.slice(0, 10));
        isWatched = true;
      }
    }

    const sortedDates = Array.from(dates).sort((a, b) => b.localeCompare(a));
    return {
      isWatched,
      latestDate: sortedDates[0] || null,
      sameDateLogged: validDate ? dates.has(watchedDate) : false,
    };
  }, [selectedTitle, watchedDate, playlistWatchedMovies, mediaLogs, manualEntries]);

  // Helper: is an episode already logged on the exact currently-selected date?
  const isLoggedOnSelectedDate = (seasonNum: number, epNum: number): boolean => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(watchedDate)) return false;
    const info = watchedEpInfoMap.get(epKey(seasonNum, epNum));
    return Boolean(info && info.dates.has(watchedDate));
  };

  // Unwatched & non-duplicate episodes inside the active season
  const activeUnwatchedEpisodes = useMemo(() => {
    if (activeSeasonNum === null) return [];
    return activeEpisodes.filter((ep) => {
      const info = watchedEpInfoMap.get(epKey(activeSeasonNum, ep.episode_number));
      if (info && info.dates.has(watchedDate)) return false;
      return !info;
    });
  }, [activeEpisodes, activeSeasonNum, watchedEpInfoMap, watchedDate]);

  const activeSeasonAllUnwatchedSelected =
    activeSeasonNum !== null &&
    activeUnwatchedEpisodes.length > 0 &&
    activeUnwatchedEpisodes.every((ep) =>
      selectedEpKeys.has(epKey(activeSeasonNum, ep.episode_number))
    );

  // Filter out any selected episode that is already logged on the exact chosen date
  const validSelectedEpKeys = useMemo(() => {
    const out: string[] = [];
    for (const k of selectedEpKeys) {
      const [sStr, eStr] = k.split(':');
      const sNum = Number(sStr);
      const eNum = Number(eStr);
      const info = watchedEpInfoMap.get(k);
      if (info && /^\d{4}-\d{2}-\d{2}$/.test(watchedDate) && info.dates.has(watchedDate)) {
        continue;
      }
      if (Number.isInteger(sNum) && Number.isInteger(eNum)) {
        out.push(k);
      }
    }
    return out;
  }, [selectedEpKeys, watchedEpInfoMap, watchedDate]);

  const toggleEpisode = (seasonNum: number, epNum: number) => {
    if (isLoggedOnSelectedDate(seasonNum, epNum)) return;
    setSubmitError(null);
    const k = epKey(seasonNum, epNum);
    setSelectedEpKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const handleToggleActiveSeason = () => {
    if (activeSeasonNum === null || activeUnwatchedEpisodes.length === 0) return;
    setSubmitError(null);
    setSelectedEpKeys((prev) => {
      const next = new Set(prev);
      if (activeSeasonAllUnwatchedSelected) {
        for (const ep of activeUnwatchedEpisodes) {
          next.delete(epKey(activeSeasonNum, ep.episode_number));
        }
      } else {
        for (const ep of activeUnwatchedEpisodes) {
          next.add(epKey(activeSeasonNum, ep.episode_number));
        }
      }
      return next;
    });
  };

  const handleSelectAllSeasons = async () => {
    if (!selectedTitle || selectedTitle.media_type !== 'tv' || selectingAllSeasons) return;
    const regularSeasons = seasons.filter((s) => s.season_number > 0 && s.episode_count > 0);
    if (regularSeasons.length === 0) return;

    setSubmitError(null);
    setSelectingAllSeasons(true);

    try {
      const fetchedDetails: Record<number, TmdbSeasonDetails> = { ...seasonDetailsRef.current };
      for (const s of regularSeasons) {
        if (!fetchedDetails[s.season_number]) {
          const details = await fetchTvSeasonDetails(selectedTitle.id, s.season_number);
          fetchedDetails[s.season_number] = details;
        }
      }
      seasonDetailsRef.current = fetchedDetails;
      setSeasonDetailsMap(fetchedDetails);

      setSelectedEpKeys((prev) => {
        const next = new Set(prev);
        for (const s of regularSeasons) {
          const details = fetchedDetails[s.season_number];
          if (!details) continue;
          for (const ep of details.episodes) {
            const k = epKey(s.season_number, ep.episode_number);
            const info = watchedEpInfoMap.get(k);
            // Automatically keep previously watched episodes untouched; select all unwatched episodes!
            if (info) continue;
            next.add(k);
          }
        }
        return next;
      });
    } catch (err) {
      setSubmitError(
        toTitleCase(
          err instanceof Error ? err.message : 'Could Not Load All Seasons From TMDB.'
        )
      );
    } finally {
      setSelectingAllSeasons(false);
    }
  };

  const handleClearSelection = () => {
    setSubmitError(null);
    setSelectedEpKeys(new Set());
  };

  const handleSwitchType = (next: MediaType) => {
    if (next === mediaType) return;
    setMediaType(next);
    setSelectedTitle(null);
    setResults([]);
    setSeasons([]);
    setActiveSeasonNum(null);
    setSeasonDetailsMap({});
    seasonDetailsRef.current = {};
    setSelectedEpKeys(new Set());
    setSubmitError(null);
    setSearchError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTitle || saving) return;

    setSubmitError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(watchedDate)) {
      setSubmitError('Please Select A Valid Watch Date.');
      return;
    }

    if (selectedTitle.media_type === 'movie') {
      if (movieWatchedInfo.sameDateLogged) {
        setSubmitError(
          'This Movie Is Already Logged For That Date. Pick A Different Date To Log A Rewatch.'
        );
        return;
      }

      setSaving(true);
      const matchingWatchlistItems = allWatchlistMovieItems.get(selectedTitle.id) || [];

      if (matchingWatchlistItems.length > 0) {
        const existingLog = mediaLogs.find(
          (l) => l.media_type === 'movie' && l.tmdb_id === selectedTitle.id
        );
        const allWatchedInWatchlists = matchingWatchlistItems.every((i) => i.watched);

        if (!allWatchedInWatchlists || !existingLog?.watched_on || existingLog.exclude_from_calendar) {
          const logRes = await upsertMediaLog({
            tmdb_id: selectedTitle.id,
            media_type: 'movie',
            title: selectedTitle.title,
            poster_path: selectedTitle.poster_path,
            release_date: selectedTitle.release_date,
            watched_on:
              existingLog?.watched_on && allWatchedInWatchlists
                ? existingLog.watched_on
                : watchedDate,
            exclude_from_calendar: false,
          });
          if (logRes.error) {
            setSaving(false);
            setSubmitError(toTitleCase(logRes.error));
            return;
          }

          if (!allWatchedInWatchlists) {
            const wlRes = await setMediaWatchedGlobal(selectedTitle.id, 'movie', true);
            if (wlRes.error) {
              setSaving(false);
              setSubmitError(toTitleCase(wlRes.error));
              return;
            }
          }
          setSaving(false);
          onAdded?.(
            existingLog?.watched_on && allWatchedInWatchlists
              ? existingLog.watched_on.slice(0, 10)
              : watchedDate
          );
          onClose();
          return;
        }

        // Already watched in all Watchlists on a different date: preserve original date,
        // and record this rewatch date in manual_watch_entries.
        const rewatchRes = await addManualWatchEntry({
          media_type: 'movie',
          tmdb_id: selectedTitle.id,
          title: selectedTitle.title,
          poster_path: selectedTitle.poster_path,
          release_date: selectedTitle.release_date,
          watched_on: watchedDate,
        });
        setSaving(false);
        if (rewatchRes.error) {
          setSubmitError(toTitleCase(rewatchRes.error));
          return;
        }
        onAdded?.(watchedDate);
        onClose();
        return;
      }

      // Movie is NOT in any Watchlist: keep existing manual-only behavior.
      const res = await addManualWatchEntry({
        media_type: 'movie',
        tmdb_id: selectedTitle.id,
        title: selectedTitle.title,
        poster_path: selectedTitle.poster_path,
        release_date: selectedTitle.release_date,
        watched_on: watchedDate,
      });
      setSaving(false);

      if (res.error) {
        setSubmitError(toTitleCase(res.error));
        return;
      }
      onAdded?.(watchedDate);
      onClose();
      return;
    }

    // TV Series — Multi-Season / All-Seasons / Individual Episodes Batch Save
    if (validSelectedEpKeys.length === 0) {
      setSubmitError('Please Select At Least One Episode To Add.');
      return;
    }

    setSaving(true);
    const inWatchlist = playlistSeriesIds.has(selectedTitle.id);

    // Resolve episode metadata for every selected key from seasonDetailsRef
    const resolvedEpisodes: Array<{ seasonNum: number; ep: TmdbEpisodeDetail }> = [];
    for (const k of validSelectedEpKeys) {
      const [sStr, eStr] = k.split(':');
      const sNum = Number(sStr);
      const eNum = Number(eStr);
      let details = seasonDetailsRef.current[sNum];
      if (!details) {
        try {
          details = await fetchTvSeasonDetails(selectedTitle.id, sNum);
          seasonDetailsRef.current = { ...seasonDetailsRef.current, [sNum]: details };
        } catch (err) {
          setSaving(false);
          setSubmitError(
            toTitleCase(
              err instanceof Error ? err.message : 'Could Not Load Selected Season Episodes.'
            )
          );
          return;
        }
      }
      const ep = details.episodes.find((item) => item.episode_number === eNum);
      if (ep) resolvedEpisodes.push({ seasonNum: sNum, ep });
    }

    if (resolvedEpisodes.length === 0) {
      setSaving(false);
      setSubmitError('No Valid Episodes Selected To Save.');
      return;
    }

    if (inWatchlist) {
      // Partition: unwatched/undated sync into episode_progress (zero duplicates);
      // already-watched episodes explicitly selected for a different date log as rewatches.
      const epLookup = new Map<string, (typeof episodes)[number]>();
      for (const ep of episodes) {
        if (ep.series_tmdb_id === selectedTitle.id) {
          epLookup.set(epKey(ep.season_number, ep.episode_number), ep);
        }
      }

      const toMarkInTracker: Array<{ seasonNum: number; ep: TmdbEpisodeDetail }> = [];
      const rewatchEntries: ManualWatchEntryInput[] = [];

      for (const item of resolvedEpisodes) {
        const existingEp = epLookup.get(epKey(item.seasonNum, item.ep.episode_number));
        if (existingEp && existingEp.watched && existingEp.watched_on) {
          rewatchEntries.push({
            media_type: 'tv',
            tmdb_id: selectedTitle.id,
            title: selectedTitle.title,
            poster_path: selectedTitle.poster_path,
            release_date: selectedTitle.release_date,
            season_number: item.seasonNum,
            episode_number: item.ep.episode_number,
            episode_tmdb_id: item.ep.id,
            episode_name: item.ep.name,
            still_path: item.ep.still_path,
            runtime_minutes: item.ep.runtime,
            watched_on: watchedDate,
          });
        } else {
          toMarkInTracker.push(item);
        }
      }

      if (toMarkInTracker.length > 0) {
        const trackerRes = await bulkMarkSeasonWatched(
          toMarkInTracker.map(({ seasonNum, ep }) => ({
            series_tmdb_id: selectedTitle.id,
            series_title: selectedTitle.title,
            series_poster_path: selectedTitle.poster_path,
            season_number: seasonNum,
            episode_number: ep.episode_number,
            episode_tmdb_id: ep.id,
            episode_name: ep.name,
            still_path: ep.still_path,
            runtime_minutes: ep.runtime,
            watched: true,
            watched_on: watchedDate,
            exclude_from_calendar: false,
          }))
        );
        if (trackerRes.error) {
          setSaving(false);
          setSubmitError(toTitleCase(trackerRes.error));
          return;
        }
      }

      if (rewatchEntries.length > 0) {
        const rewatchRes = await addManualWatchEntries(rewatchEntries);
        if (rewatchRes.error) {
          setSaving(false);
          setSubmitError(toTitleCase(rewatchRes.error));
          return;
        }
      }

      // If series was previously hidden from Calendar and user explicitly opts to show it
      if (seriesIsHiddenFromCalendar && unhideHiddenSeries) {
        const visRes = await toggleMediaCalendarExclusion(
          {
            tmdb_id: selectedTitle.id,
            media_type: 'tv',
            title: selectedTitle.title,
            poster_path: selectedTitle.poster_path,
            release_date: selectedTitle.release_date,
            runtime_minutes: null,
          },
          false
        );
        if (visRes.error) {
          console.error('[WATCH AS][Calendar] Unhide Series Warning:', visRes.error);
        }
      }

      // Automatic Full-Series Completion Detection across ALL regular seasons
      const regularSeasons = seasons.filter(
        (s) => s.season_number > 0 && s.episode_count > 0
      );
      if (regularSeasons.length > 0) {
        const watchedSet = new Set<string>();
        for (const ep of episodes) {
          if (ep.series_tmdb_id === selectedTitle.id && ep.watched) {
            watchedSet.add(epKey(ep.season_number, ep.episode_number));
          }
        }
        for (const { seasonNum, ep } of toMarkInTracker) {
          watchedSet.add(epKey(seasonNum, ep.episode_number));
        }

        const totalRegularCount = regularSeasons.reduce(
          (sum, s) => sum + s.episode_count,
          0
        );
        let watchedRegularCount = 0;
        for (const key of watchedSet) {
          const sNum = Number(key.split(':')[0]);
          if (sNum > 0) watchedRegularCount += 1;
        }

        if (watchedRegularCount >= totalRegularCount) {
          let allVerifiedComplete = true;
          let hasAtLeastOneEpisode = false;

          for (const s of regularSeasons) {
            let details = seasonDetailsRef.current[s.season_number];
            if (!details) {
              try {
                details = await fetchTvSeasonDetails(selectedTitle.id, s.season_number);
                seasonDetailsRef.current = { ...seasonDetailsRef.current, [s.season_number]: details };
              } catch {
                allVerifiedComplete = false;
                break;
              }
            }
            if (details.episodes.length === 0) continue;
            hasAtLeastOneEpisode = true;
            const seasonAllWatched = details.episodes.every((ep) =>
              watchedSet.has(epKey(s.season_number, ep.episode_number))
            );
            if (!seasonAllWatched) {
              allVerifiedComplete = false;
              break;
            }
          }

          if (hasAtLeastOneEpisode && allVerifiedComplete) {
            const alreadyAllMarked = playlists.every((pl) =>
              pl.items.every(
                (i) =>
                  !(i.media_type === 'tv' && i.tmdb_id === selectedTitle.id) || i.watched
              )
            );
            if (!alreadyAllMarked) {
              const wlRes = await setMediaWatchedGlobal(selectedTitle.id, 'tv', true);
              if (wlRes.error) {
                console.error('[WATCH AS][Watchlists] Series Completion Sync Warning:', wlRes.error);
              }
            }
          }
        }
      }

      setSaving(false);
      onAdded?.(watchedDate);
      onClose();
      return;
    }

    // Series is NOT in any Watchlist: save all selected episodes across all selected seasons manually.
    const inputs: ManualWatchEntryInput[] = resolvedEpisodes.map(({ seasonNum, ep }) => ({
      media_type: 'tv',
      tmdb_id: selectedTitle.id,
      title: selectedTitle.title,
      poster_path: selectedTitle.poster_path,
      release_date: selectedTitle.release_date,
      season_number: seasonNum,
      episode_number: ep.episode_number,
      episode_tmdb_id: ep.id,
      episode_name: ep.name,
      still_path: ep.still_path,
      runtime_minutes: ep.runtime,
      watched_on: watchedDate,
    }));

    const res = await addManualWatchEntries(inputs);
    setSaving(false);

    if (res.error) {
      setSubmitError(toTitleCase(res.error));
      return;
    }
    onAdded?.(watchedDate);
    onClose();
  };

  const isTvMode = selectedTitle ? selectedTitle.media_type === 'tv' : mediaType === 'tv';
  const accentColor = isTvMode ? '#20e6d2' : '#c8ff2e';
  const accentRim = isTvMode ? '#009c8d' : '#7ea800';
  const currentStep = !selectedTitle
    ? 1
    : isTvMode
      ? validSelectedEpKeys.length > 0
        ? 3
        : 2
      : 2;

  const steps = isTvMode
    ? [
        { num: 1, label: 'Find Series' },
        { num: 2, label: 'Pick Seasons & Episodes' },
        { num: 3, label: 'Save Date' },
      ]
    : [
        { num: 1, label: 'Find Movie' },
        { num: 2, label: 'Pick Date' },
      ];

  const activeSeasonLabel =
    activeSeasonNum === null
      ? 'Season'
      : activeSeasonNum > 0
        ? `Season ${activeSeasonNum}`
        : 'Specials';

  const submitLabel = saving
    ? 'Saving Entries...'
    : selectedTitle?.media_type === 'tv'
      ? validSelectedEpKeys.length === 0
        ? 'Select Episodes To Add'
        : validSelectedEpKeys.length === 1
          ? 'Add 1 Episode'
          : `Add ${validSelectedEpKeys.length} Episodes`
      : movieWatchedInfo.isWatched && !movieWatchedInfo.sameDateLogged
        ? 'Log Movie Rewatch'
        : 'Add Movie To Calendar';

  // Selected season breakdown summary (for clarity when multiple seasons are selected)
  const selectedSeasonsSummary = useMemo(() => {
    const counts = new Map<number, number>();
    for (const k of validSelectedEpKeys) {
      const sNum = Number(k.split(':')[0]);
      counts.set(sNum, (counts.get(sNum) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([sNum, cnt]) => `${sNum > 0 ? `S${sNum}` : 'SP'}: ${cnt}`);
  }, [validSelectedEpKeys]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[135] flex items-center justify-center p-2.5 sm:p-5 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-manual-watch-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !saving && onClose()}
            className="absolute inset-0 bg-black/84"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="relative w-full max-w-3xl rounded-[26px] sm:rounded-[30px] border-2 bg-[#0a1211] overflow-hidden max-h-[92vh] flex flex-col min-w-0"
            style={{
              borderColor: `${accentColor}99`,
              boxShadow:
                '0 1px 0 rgba(255,255,255,0.12) inset, 0 10px 0 0 #060908, 0 36px 80px -16px rgba(0,0,0,0.95)',
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none h-[3px] w-full shrink-0"
              style={{ backgroundColor: accentColor }}
            />

            {/* Pinned Header */}
            <div className="shrink-0 px-4 sm:px-6 pt-5 pb-4 border-b-2 border-[#223532] bg-[#080f0e] space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className="shrink-0 w-10 h-10 sm:w-11 sm:h-11 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center"
                    style={{
                      backgroundColor: accentColor,
                      color: '#0c0f0e',
                      boxShadow: `0 3px 0 0 ${accentRim}`,
                    }}
                  >
                    {isTvMode ? (
                      <Tv size={19} strokeWidth={2.6} />
                    ) : (
                      <Film size={19} strokeWidth={2.6} />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p
                      className="font-mono-num text-[11px] font-bold"
                      style={{ color: accentColor }}
                    >
                      Manual Watch Logger
                    </p>
                    <h2
                      id="add-manual-watch-title"
                      className="font-display font-black text-xl sm:text-2xl text-[#f6f2e8] leading-tight"
                    >
                      Add Watched Titles
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  aria-label="Close Add Watched Titles Window"
                  className="btn-3d btn-3d-surface w-9 h-9 !p-0 shrink-0"
                >
                  <X size={17} />
                </button>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl border-2 border-[#283c38] bg-[#0d1615] self-start">
                  <button
                    type="button"
                    onClick={() => handleSwitchType('movie')}
                    className={`btn-3d h-8 px-3.5 text-xs !rounded-lg ${
                      mediaType === 'movie'
                        ? 'btn-3d-lime'
                        : '!border-0 !bg-transparent !text-[#b9cbc3] !shadow-none hover:!text-[#f6f2e8]'
                    }`}
                  >
                    <Film size={13} strokeWidth={2.6} />
                    Movie
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchType('tv')}
                    className={`btn-3d h-8 px-3.5 text-xs !rounded-lg ${
                      mediaType === 'tv'
                        ? 'btn-3d-aqua'
                        : '!border-0 !bg-transparent !text-[#b9cbc3] !shadow-none hover:!text-[#f6f2e8]'
                    }`}
                  >
                    <Tv size={13} strokeWidth={2.6} />
                    TV Series
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {steps.map((step, idx) => {
                    const isActive = currentStep === step.num;
                    const isDone = currentStep > step.num;
                    return (
                      <React.Fragment key={step.num}>
                        <span
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono-num text-[10.5px] font-bold transition-colors"
                          style={{
                            backgroundColor: isActive
                              ? `${accentColor}20`
                              : isDone
                                ? '#13211e'
                                : '#0d1514',
                            borderColor: isActive
                              ? accentColor
                              : isDone
                                ? `${accentColor}66`
                                : '#263834',
                            color: isActive || isDone ? accentColor : '#7c948c',
                          }}
                        >
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-current text-[9px]">
                            {isDone ? <Check size={9} strokeWidth={3} /> : step.num}
                          </span>
                          {step.label}
                        </span>
                        {idx < steps.length - 1 && (
                          <span className="w-2 h-[2px] rounded-full bg-[#263834]" />
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>

              {!selectedTitle && (
                <div className="relative">
                  <Search
                    size={17}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8ea49c]"
                  />
                  <input
                    ref={inputRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={
                      mediaType === 'movie'
                        ? 'Search Any Movie Name...'
                        : 'Search Any TV Series Name...'
                    }
                    className="input-3d !pl-11 !py-3 text-sm"
                  />
                </div>
              )}
            </div>

            {/* Scrollable Content Body */}
            <div className="clean-scroll flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 min-w-0">
              {manualMissingTable && (
                <div
                  role="alert"
                  className="rounded-2xl border-2 border-[#ffd13b] bg-[#1d180a] p-4 flex items-start gap-3 text-xs text-[#ffe68a] leading-relaxed"
                >
                  <AlertCircle size={17} className="shrink-0 mt-0.5" />
                  <span>
                    Please Run <code>supabase/migrations/009_manual_watch_entries.sql</code> In Your
                    Supabase SQL Editor To Enable Saving Manual Watch Entries.
                  </span>
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="rounded-2xl border-2 border-[#e63946] bg-[#241013] p-4 flex items-start gap-3 text-xs font-semibold text-[#ffe3e6]"
                >
                  <AlertCircle size={17} className="shrink-0 mt-0.5 text-[#ff6b7a]" />
                  <span>{submitError}</span>
                </div>
              )}

              {!selectedTitle ? (
                <>
                  {query.trim().length < 2 && (
                    <div className="rounded-[22px] border-2 border-dashed border-[#2c403c] bg-[#0d1615] py-10 px-5 text-center space-y-3">
                      <div
                        className="mx-auto w-12 h-12 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center"
                        style={{
                          backgroundColor: `${accentColor}20`,
                          borderColor: `${accentColor}66`,
                          color: accentColor,
                        }}
                      >
                        <Sparkles size={21} />
                      </div>
                      <p className="font-display font-bold text-base sm:text-lg text-[#f6f2e8]">
                        {mediaType === 'movie'
                          ? 'Find A Movie To Log'
                          : 'Find A TV Series To Log Seasons Or Episodes'}
                      </p>
                      <p className="text-xs text-[#9cb2aa] max-w-md mx-auto leading-relaxed">
                        {mediaType === 'movie'
                          ? 'Search By Title, Pick Your Exact Watch Date, And Sync Directly With Your Calendar And Watchlists.'
                          : 'Existing Watched Seasons And Episodes Are Automatically Recognized. Select All Seasons, Multiple Seasons, Or Individual Episodes.'}
                      </p>
                    </div>
                  )}

                  {searching && <CinemaLoader compact label="Searching TMDB" />}

                  {!searching && searchError && (
                    <div className="rounded-2xl border-2 border-[#ff5a26] bg-[#22120e] p-4 text-xs text-[#ffd6c5]">
                      {searchError}
                    </div>
                  )}

                  {!searching &&
                    !searchError &&
                    query.trim().length >= 2 &&
                    results.length === 0 && (
                      <div className="py-12 text-center space-y-1.5">
                        <p className="font-display font-bold text-base text-[#f6f2e8]">
                          No Matches Found
                        </p>
                        <p className="text-xs text-[#9cb2aa]">
                          Try A Different Spelling Or Search Term For &ldquo;{toTitleCase(query.trim())}&rdquo;.
                        </p>
                      </div>
                    )}

                  {!searching && !searchError && results.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {results.map((media) => (
                        <button
                          key={`${media.media_type}-${media.id}`}
                          type="button"
                          onClick={() => {
                            setSelectedTitle(media);
                            setSubmitError(null);
                          }}
                          className="group w-full text-left rounded-2xl border-2 border-[#2a3e3a] bg-[#0e1817] hover:border-[#ffd13b] p-3 flex items-center gap-3.5 transition-all cursor-pointer min-w-0"
                          style={{ boxShadow: '0 4px 0 0 #070a09' }}
                        >
                          <div className="shrink-0 w-12 aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#0c0f0e]">
                            <PosterArtwork
                              posterPath={media.poster_path}
                              title={media.title}
                              mediaType={media.media_type}
                              size="w185"
                              className="w-full h-full"
                            />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <p className="font-display font-bold text-sm text-[#f6f2e8] leading-snug line-clamp-2 break-words">
                              {media.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10.5px]">
                              <span
                                className="ink-sharp px-1.5 py-0.5 rounded-md border border-[#0c0f0e] text-[10px] font-bold"
                                style={{
                                  backgroundColor:
                                    media.media_type === 'tv'
                                      ? 'var(--accent-aqua)'
                                      : 'var(--accent-lime)',
                                  color: '#0c0f0e',
                                }}
                              >
                                {media.media_type === 'tv' ? 'Series' : 'Movie'}
                              </span>
                              <span className="text-[#9fb3ab]">
                                {formatReleaseYear(media.release_date)}
                              </span>
                            </div>
                          </div>
                          <span
                            className="shrink-0 font-mono-num text-[10px] font-bold px-2.5 py-1 rounded-lg border transition-colors"
                            style={{
                              borderColor: `${accentColor}55`,
                              color: accentColor,
                            }}
                          >
                            Select
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <form
                  id="manual-watch-entry-form"
                  onSubmit={(e) => void handleSubmit(e)}
                  className="space-y-5 min-w-0"
                >
                  {/* Selected Title Banner + Date Card */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 min-w-0">
                    <div
                      className="md:col-span-7 rounded-2xl border-2 bg-[#0e1817] p-3.5 flex items-center justify-between gap-3 min-w-0"
                      style={{
                        borderColor: `${accentColor}55`,
                        boxShadow: '0 4px 0 0 #070a09',
                      }}
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div className="shrink-0 w-12 sm:w-14 aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#0c0f0e]">
                          <PosterArtwork
                            posterPath={selectedTitle.poster_path}
                            title={selectedTitle.title}
                            mediaType={selectedTitle.media_type}
                            size="w185"
                            className="w-full h-full"
                          />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <span
                            className="inline-flex items-center gap-1 ink-sharp px-2 py-0.5 rounded-md border border-[#0c0f0e] font-mono-num text-[10px] font-bold"
                            style={{
                              backgroundColor: accentColor,
                              color: '#0c0f0e',
                            }}
                          >
                            {isTvMode ? <Tv size={10} /> : <Film size={10} />}
                            {isTvMode ? 'TV Series' : 'Movie'}
                          </span>
                          <p className="font-display font-bold text-sm sm:text-base text-[#f6f2e8] leading-snug break-words line-clamp-2">
                            {selectedTitle.title}
                          </p>
                          <p className="font-mono-num text-[11px] text-[#9cb2aa]">
                            Released {formatReleaseYear(selectedTitle.release_date)}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {selectedInWatchlist && (
                              <span className="inline-flex items-center gap-1 font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#ffd13b]/45 bg-[#1b1709] text-[#ffd13b]">
                                <Check size={10} strokeWidth={3} />
                                Syncs With Watchlist
                              </span>
                            )}
                            {selectedTitle.media_type === 'movie' && movieWatchedInfo.isWatched && (
                              <span className="inline-flex items-center gap-1 font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#c8ff2e]/50 bg-[#14200e] text-[#c8ff2e]">
                                <Check size={10} strokeWidth={3} />
                                Already Watched
                                {movieWatchedInfo.latestDate
                                  ? ` · ${formatShortCalendarDate(movieWatchedInfo.latestDate)}`
                                  : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTitle(null);
                          setSelectedEpKeys(new Set());
                          setSubmitError(null);
                        }}
                        className="btn-3d btn-3d-surface h-8 px-3 text-[11px] shrink-0"
                      >
                        Change
                      </button>
                    </div>

                    {/* Watched Date Card */}
                    <div
                      className="md:col-span-5 rounded-2xl border-2 border-[#ffd13b]/50 bg-[#12140d] p-3.5 flex flex-col justify-center gap-2 min-w-0"
                      style={{ boxShadow: '0 4px 0 0 #070a09' }}
                    >
                      <label
                        htmlFor="manual-watch-date"
                        className="inline-flex items-center gap-1.5 font-mono-num text-[11px] font-bold text-[#ffd13b]"
                      >
                        <Calendar size={13} />
                        Watched Date (IST)
                      </label>
                      <input
                        id="manual-watch-date"
                        type="date"
                        value={watchedDate}
                        onChange={(e) => {
                          setWatchedDate(e.target.value);
                          setSubmitError(null);
                        }}
                        className="input-3d !py-2.5 text-sm font-mono-num font-bold [color-scheme:dark]"
                        required
                      />
                    </div>
                  </div>

                  {/* Movie Already Watched / Same-Date Notice */}
                  {selectedTitle.media_type === 'movie' && movieWatchedInfo.sameDateLogged && (
                    <div className="rounded-2xl border-2 border-[#ff7a4d]/70 bg-[#22130e] p-3.5 flex items-start gap-2.5 text-xs text-[#ffd6c5]">
                      <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#ff7a4d]" />
                      <span>
                        This Movie Is Already Logged On {formatShortCalendarDate(watchedDate)}. Pick A Different Date To Log A Rewatch.
                      </span>
                    </div>
                  )}

                  {selectedTitle.media_type === 'movie' &&
                    movieWatchedInfo.isWatched &&
                    !movieWatchedInfo.sameDateLogged && (
                      <div className="rounded-2xl border-2 border-[#c8ff2e]/45 bg-[#121b0f] p-3.5 flex items-start gap-2.5 text-xs text-[#dffaa0]">
                        <Check size={16} className="shrink-0 mt-0.5 text-[#c8ff2e]" />
                        <span>
                          Recognized As Already Watched
                          {movieWatchedInfo.latestDate
                            ? ` On ${formatShortCalendarDate(movieWatchedInfo.latestDate)}`
                            : ''}
                          . Saving On {formatShortCalendarDate(watchedDate)} Preserves Your Original Watch Date And Logs A Rewatch.
                        </span>
                      </div>
                    )}

                  {/* Hidden From Calendar Warning for TV Series */}
                  {seriesIsHiddenFromCalendar && (
                    <label className="rounded-2xl border-2 border-[#ffd13b]/55 bg-[#1d180a] p-3.5 flex items-start gap-3 text-xs text-[#ffe68a] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={unhideHiddenSeries}
                        onChange={(e) => setUnhideHiddenSeries(e.target.checked)}
                        className="mt-0.5 accent-[#ffd13b] w-4 h-4 shrink-0"
                      />
                      <span>
                        This Series Is Currently Hidden From Calendar. Keep This Checked To Make Newly Selected Episodes Visible In Calendar And Its Right-Side List Immediately.
                      </span>
                    </label>
                  )}

                  {/* TV Series: Multi-Season Pill Strip + Bulk Controls + Episode Grid */}
                  {selectedTitle.media_type === 'tv' && (
                    <div className="space-y-4 min-w-0">
                      {seasonsLoading && (
                        <CinemaLoader compact label="Loading Seasons From TMDB" />
                      )}

                      {!seasonsLoading && seasonsError && (
                        <div className="rounded-2xl border-2 border-[#e63946] bg-[#210d10] p-4 text-xs text-[#ffe3e6]">
                          {seasonsError}
                        </div>
                      )}

                      {!seasonsLoading && !seasonsError && seasons.length > 0 && (
                        <>
                          {/* Interactive Multi-Season Progress Strip */}
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono-num text-[11px] font-bold text-[#20e6d2]">
                                Select Seasons (Existing Progress Recognized Automatically)
                              </span>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={selectingAllSeasons || seasonsLoading}
                                  onClick={() => void handleSelectAllSeasons()}
                                  className="btn-3d btn-3d-lime h-8 px-3 text-[10.5px]"
                                >
                                  <Layers size={13} strokeWidth={2.6} />
                                  {selectingAllSeasons ? 'Loading All Seasons...' : 'Select All Seasons'}
                                </button>
                                {validSelectedEpKeys.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={handleClearSelection}
                                    className="btn-3d btn-3d-surface h-8 px-3 text-[10.5px]"
                                  >
                                    Clear Selection
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 overflow-x-auto clean-scroll pb-1">
                              {seasons.map((season) => {
                                const isActive = activeSeasonNum === season.season_number;
                                const prog = seasonProgressMap.get(season.season_number) || {
                                  watchedCount: 0,
                                  newlySelectedCount: 0,
                                };
                                const totalCnt = season.episode_count || 0;
                                const isSeasonDone = totalCnt > 0 && prog.watchedCount >= totalCnt;
                                const isPartial = prog.watchedCount > 0 && prog.watchedCount < totalCnt;

                                return (
                                  <button
                                    key={season.id}
                                    type="button"
                                    onClick={() => setActiveSeasonNum(season.season_number)}
                                    className="relative shrink-0 inline-flex items-center gap-2 h-10 px-3.5 rounded-xl border-2 font-display font-bold text-xs whitespace-nowrap transition-colors cursor-pointer"
                                    style={{
                                      backgroundColor: isActive
                                        ? '#20e6d2'
                                        : isSeasonDone
                                          ? 'rgba(200, 255, 46, 0.14)'
                                          : isPartial
                                            ? 'rgba(255, 209, 59, 0.12)'
                                            : '#0e1716',
                                      borderColor: isActive
                                        ? '#0c0f0e'
                                        : isSeasonDone
                                          ? '#c8ff2e'
                                          : isPartial
                                            ? '#ffd13b'
                                            : '#2f4540',
                                      color: isActive ? '#0c0f0e' : '#f6f2e8',
                                      boxShadow: isActive
                                        ? '0 3px 0 0 #008275'
                                        : '0 3px 0 0 #070a09',
                                    }}
                                  >
                                    <span>
                                      {season.season_number > 0
                                        ? `Season ${season.season_number}`
                                        : 'Specials'}
                                    </span>
                                    <span
                                      className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded-md inline-flex items-center gap-0.5"
                                      style={{
                                        backgroundColor: isActive
                                          ? 'rgba(12,15,14,0.2)'
                                          : isSeasonDone
                                            ? '#c8ff2e'
                                            : isPartial
                                              ? '#ffd13b'
                                              : '#1a2826',
                                        color:
                                          isActive || isSeasonDone || isPartial
                                            ? '#0c0f0e'
                                            : '#b5c8c0',
                                      }}
                                    >
                                      {isSeasonDone && <Check size={10} strokeWidth={3} />}
                                      {prog.watchedCount}/{totalCnt}
                                    </span>
                                    {prog.newlySelectedCount > 0 && (
                                      <span className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#0c0f0e] text-[#20e6d2] border border-[#20e6d2]/60">
                                        +{prog.newlySelectedCount}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Active Season Toolbar */}
                          <div className="rounded-2xl border-2 border-[#2a3e3a] bg-[#0e1716] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <div className="relative">
                                <select
                                  aria-label="Jump To Season"
                                  value={activeSeasonNum ?? ''}
                                  onChange={(e) => setActiveSeasonNum(Number(e.target.value))}
                                  className="input-3d !py-2 !pl-3 !pr-8 text-xs font-semibold appearance-none cursor-pointer [color-scheme:dark] !w-auto"
                                >
                                  {seasons.map((s) => (
                                    <option key={s.id} value={s.season_number}>
                                      {s.season_number > 0
                                        ? `Season ${s.season_number} (${s.episode_count} ${
                                            s.episode_count === 1 ? 'Episode' : 'Episodes'
                                          })`
                                        : `Specials (${s.episode_count} ${
                                            s.episode_count === 1 ? 'Episode' : 'Episodes'
                                          })`}
                                    </option>
                                  ))}
                                </select>
                                <ChevronDown
                                  size={14}
                                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#20e6d2]"
                                />
                              </div>

                              <span className="font-mono-num text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-[#20e6d2]/45 bg-[#0f1f1e] text-[#20e6d2]">
                                {validSelectedEpKeys.length} New Selected
                              </span>
                            </div>

                            <button
                              type="button"
                              disabled={
                                episodesLoading || activeUnwatchedEpisodes.length === 0
                              }
                              onClick={handleToggleActiveSeason}
                              className="btn-3d btn-3d-aqua h-9 px-3.5 text-[11px] shrink-0"
                            >
                              <CheckCheck size={14} strokeWidth={2.6} />
                              {activeUnwatchedEpisodes.length === 0
                                ? `${activeSeasonLabel} Complete`
                                : activeSeasonAllUnwatchedSelected
                                  ? `Deselect ${activeSeasonLabel}`
                                  : `Select All ${activeSeasonLabel}`}
                            </button>
                          </div>

                          {/* Selected Seasons Summary Chips */}
                          {selectedSeasonsSummary.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[10.5px]">
                              <span className="text-[#9cb2aa] font-semibold">Pending Add:</span>
                              {selectedSeasonsSummary.map((label) => (
                                <span
                                  key={label}
                                  className="px-2 py-0.5 rounded-md border border-[#20e6d2]/45 bg-[#0f2120] text-[#20e6d2] font-bold"
                                >
                                  {label}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Episodes Grid */}
                          {episodesLoading ? (
                            <CinemaLoader compact label="Loading Season Episodes" />
                          ) : episodesError ? (
                            <div className="rounded-2xl border-2 border-[#e63946] bg-[#210d10] p-4 text-xs text-[#ffe3e6]">
                              {episodesError}
                            </div>
                          ) : activeEpisodes.length === 0 ? (
                            <div className="rounded-2xl border border-dashed border-[#314541] p-8 text-center text-xs text-[#9cb2aa]">
                              No Episodes Listed On TMDB For This Season.
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[300px] overflow-y-auto clean-scroll pr-1">
                              {activeEpisodes.map((ep) => {
                                const sNum = activeSeasonNum ?? 0;
                                const k = epKey(sNum, ep.episode_number);
                                const existingInfo = watchedEpInfoMap.get(k);
                                const isAlreadyWatched = Boolean(existingInfo);
                                const isSameDateLogged = Boolean(
                                  existingInfo &&
                                    /^\d{4}-\d{2}-\d{2}$/.test(watchedDate) &&
                                    existingInfo.dates.has(watchedDate)
                                );
                                const isChecked = !isSameDateLogged && selectedEpKeys.has(k);
                                const still = getStillUrl(ep.still_path, 'w300');
                                const code = formatEpisodeCode(sNum, ep.episode_number);

                                return (
                                  <button
                                    key={ep.id}
                                    type="button"
                                    disabled={isSameDateLogged}
                                    onClick={() => toggleEpisode(sNum, ep.episode_number)}
                                    aria-pressed={isChecked || isAlreadyWatched}
                                    className={`w-full text-left rounded-2xl border-2 p-2.5 flex items-start gap-3 transition-all min-w-0 ${
                                      isSameDateLogged
                                        ? 'border-[#334828] bg-[#10190f] opacity-75 cursor-not-allowed'
                                        : isChecked
                                          ? 'border-[#20e6d2] bg-[#0e2020] cursor-pointer'
                                          : isAlreadyWatched
                                            ? 'border-[#c8ff2e]/50 bg-[#111a0f] hover:border-[#c8ff2e] cursor-pointer'
                                            : 'border-[#2a3e3a] bg-[#0d1615] hover:border-[#4b6862] cursor-pointer'
                                    }`}
                                    style={{
                                      boxShadow: isChecked
                                        ? '0 3px 0 0 #008275'
                                        : '0 3px 0 0 #070a09',
                                    }}
                                  >
                                    {/* Checkbox */}
                                    <span
                                      aria-hidden="true"
                                      className="shrink-0 mt-0.5 w-5 h-5 rounded-md border-2 flex items-center justify-center transition-colors"
                                      style={{
                                        backgroundColor: isChecked
                                          ? '#20e6d2'
                                          : isAlreadyWatched
                                            ? '#c8ff2e'
                                            : 'transparent',
                                        borderColor:
                                          isChecked || isAlreadyWatched ? '#0c0f0e' : '#56706a',
                                        color: '#0c0f0e',
                                      }}
                                    >
                                      {(isChecked || isAlreadyWatched) && (
                                        <Check size={13} strokeWidth={3.2} />
                                      )}
                                    </span>

                                    {still && (
                                      <div className="hidden min-[440px]:block shrink-0 w-16 aspect-video rounded-lg overflow-hidden border border-[#0c0f0e] bg-[#131f1e]">
                                        <img
                                          src={still}
                                          alt={code}
                                          loading="lazy"
                                          decoding="async"
                                          className="w-full h-full object-cover"
                                        />
                                      </div>
                                    )}

                                    <div className="min-w-0 flex-1 space-y-1">
                                      <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[10px]">
                                        <span
                                          className="ink-sharp font-bold px-1.5 py-0.5 rounded border border-[#0c0f0e]"
                                          style={{
                                            backgroundColor: isChecked
                                              ? '#20e6d2'
                                              : isAlreadyWatched
                                                ? '#c8ff2e'
                                                : '#1a2826',
                                            color:
                                              isChecked || isAlreadyWatched
                                                ? '#0c0f0e'
                                                : '#20e6d2',
                                          }}
                                        >
                                          {code}
                                        </span>
                                        {ep.runtime ? (
                                          <span className="inline-flex items-center gap-0.5 text-[#ffd13b] font-bold">
                                            <Clock size={9} />
                                            {ep.runtime} Min
                                          </span>
                                        ) : null}
                                        {isSameDateLogged ? (
                                          <span className="font-bold px-1.5 py-0.5 rounded bg-[#1d180a] border border-[#ffd13b]/45 text-[#ffd13b]">
                                            Logged On Date
                                          </span>
                                        ) : isChecked && isAlreadyWatched ? (
                                          <span className="font-bold px-1.5 py-0.5 rounded bg-[#0e2020] border border-[#20e6d2]/55 text-[#20e6d2]">
                                            Rewatch Selected
                                          </span>
                                        ) : isAlreadyWatched ? (
                                          <span className="font-bold px-1.5 py-0.5 rounded bg-[#152110] border border-[#c8ff2e]/45 text-[#c8ff2e]">
                                            Watched
                                            {existingInfo?.latestDate
                                              ? ` · ${formatShortCalendarDate(
                                                  existingInfo.latestDate
                                                )}`
                                              : ''}
                                          </span>
                                        ) : null}
                                      </div>
                                      <p className="text-xs font-semibold text-[#f6f2e8] leading-snug break-words">
                                        {ep.name || `Episode ${ep.episode_number}`}
                                      </p>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}

                      {!seasonsLoading && !seasonsError && seasons.length === 0 && (
                        <p className="text-xs text-[#9cb2aa]">
                          No Season Information Found On TMDB For This Series.
                        </p>
                      )}
                    </div>
                  )}
                </form>
              )}
            </div>

            {/* Pinned Footer */}
            {selectedTitle && (
              <div className="shrink-0 px-4 sm:px-6 py-4 border-t-2 border-[#223532] bg-[#080f0e] flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-[11px] font-medium text-[#95aba3] text-center sm:text-left">
                  {selectedTitle.media_type === 'tv'
                    ? validSelectedEpKeys.length > 0
                      ? `Ready To Add ${validSelectedEpKeys.length} ${
                          validSelectedEpKeys.length === 1 ? 'Episode' : 'Episodes'
                        } For ${formatShortCalendarDate(watchedDate)}.`
                      : 'Already Watched Episodes Are Kept Intact. Select Unwatched Episodes To Add.'
                    : `Saves To Calendar & Watchlists For ${formatShortCalendarDate(watchedDate)}.`}
                </p>

                <div className="flex items-center justify-end gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={onClose}
                    className="btn-3d btn-3d-surface h-10 px-4 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    form="manual-watch-entry-form"
                    disabled={
                      saving ||
                      selectingAllSeasons ||
                      (selectedTitle.media_type === 'movie'
                        ? movieWatchedInfo.sameDateLogged
                        : seasonsLoading || validSelectedEpKeys.length === 0)
                    }
                    className={`btn-3d h-10 px-5 text-xs ${
                      isTvMode ? 'btn-3d-aqua' : 'btn-3d-lime'
                    }`}
                  >
                    <Plus size={14} strokeWidth={3} />
                    {submitLabel}
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
