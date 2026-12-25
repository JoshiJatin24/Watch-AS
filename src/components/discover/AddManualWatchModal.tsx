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
import { formatEpisodeCode, getTodayIstIso } from '../../lib/dateTz';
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
  } = useTracker();

  const [mediaType, setMediaType] = useState<MediaType>('movie');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TmdbMediaItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedTitle, setSelectedTitle] = useState<TmdbMediaItem | null>(null);
  const [watchedDate, setWatchedDate] = useState<string>(defaultDate || getTodayIstIso());

  // TV Season & Multi-Episode Selection State
  const [seasons, setSeasons] = useState<TmdbSeasonSummary[]>([]);
  const [seasonsLoading, setSeasonsLoading] = useState(false);
  const [seasonsError, setSeasonsError] = useState<string | null>(null);
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number | null>(null);
  const [seasonDetailsMap, setSeasonDetailsMap] = useState<Record<number, TmdbSeasonDetails>>({});
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState<string | null>(null);
  const [selectedEpNumbers, setSelectedEpNumbers] = useState<Set<number>>(new Set());

  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const prevOpenRef = useRef(false);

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
    setSelectedSeasonNum(null);
    setSeasonDetailsMap({});
    setEpisodesError(null);
    setSelectedEpNumbers(new Set());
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
    setSelectedSeasonNum(null);
    setSeasonDetailsMap({});
    setSelectedEpNumbers(new Set());
    setEpisodesError(null);

    fetchTvSeasonsList(selectedTitle.id, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setSeasons(res.seasons);
        const firstRegular =
          res.seasons.find((s) => s.season_number > 0) || res.seasons[0];
        if (firstRegular) {
          setSelectedSeasonNum(firstRegular.season_number);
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

  // Load episodes whenever selected season changes
  useEffect(() => {
    if (
      !open ||
      !selectedTitle ||
      selectedTitle.media_type !== 'tv' ||
      selectedSeasonNum === null
    ) {
      return;
    }
    if (seasonDetailsMap[selectedSeasonNum]) {
      return;
    }

    const controller = new AbortController();
    const targetSeason = selectedSeasonNum;
    setEpisodesLoading(true);
    setEpisodesError(null);

    fetchTvSeasonDetails(selectedTitle.id, targetSeason, controller.signal)
      .then((details) => {
        if (controller.signal.aborted) return;
        setSeasonDetailsMap((prev) => ({ ...prev, [targetSeason]: details }));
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedTitle, selectedSeasonNum]);

  const activeEpisodes: TmdbEpisodeDetail[] = useMemo(() => {
    if (selectedSeasonNum === null) return [];
    return seasonDetailsMap[selectedSeasonNum]?.episodes || [];
  }, [seasonDetailsMap, selectedSeasonNum]);

  // Precompute active Watchlist membership and watched keys so Add Watched Titles
  // syncs directly with Watchlists (no duplicates) and detects full-series completion.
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

  // Track which episodes in the active season are already logged on the chosen date
  const alreadyLoggedEpNums = useMemo(() => {
    const logged = new Set<number>();
    if (!selectedTitle || selectedTitle.media_type !== 'tv' || selectedSeasonNum === null) {
      return logged;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(watchedDate)) return logged;

    for (const m of manualEntries) {
      if (
        m.media_type === 'tv' &&
        m.tmdb_id === selectedTitle.id &&
        m.season_number === selectedSeasonNum &&
        m.episode_number !== null &&
        m.watched_on.slice(0, 10) === watchedDate
      ) {
        logged.add(m.episode_number);
      }
    }

    for (const ep of episodes) {
      if (
        ep.watched &&
        playlistSeriesIds.has(ep.series_tmdb_id) &&
        ep.series_tmdb_id === selectedTitle.id &&
        ep.season_number === selectedSeasonNum &&
        ep.watched_on?.slice(0, 10) === watchedDate
      ) {
        logged.add(ep.episode_number);
      }
    }
    return logged;
  }, [selectedTitle, selectedSeasonNum, watchedDate, manualEntries, episodes, playlistSeriesIds]);

  // Check if selected movie is already logged on the chosen date
  const movieAlreadyLoggedOnDate = useMemo(() => {
    if (!selectedTitle || selectedTitle.media_type !== 'movie') return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(watchedDate)) return false;

    const dupManual = manualEntries.some(
      (m) =>
        m.media_type === 'movie' &&
        m.tmdb_id === selectedTitle.id &&
        m.watched_on.slice(0, 10) === watchedDate
    );
    if (dupManual) return true;

    return mediaLogs.some(
      (log) =>
        log.media_type === 'movie' &&
        log.tmdb_id === selectedTitle.id &&
        log.watched_on?.slice(0, 10) === watchedDate &&
        playlistWatchedMovies.has(log.tmdb_id)
    );
  }, [selectedTitle, watchedDate, manualEntries, mediaLogs, playlistWatchedMovies]);

  // Available (non-duplicate) episodes for current date
  const selectableEpisodes = useMemo(
    () => activeEpisodes.filter((ep) => !alreadyLoggedEpNums.has(ep.episode_number)),
    [activeEpisodes, alreadyLoggedEpNums]
  );

  // Selected valid episode objects (automatically excludes any episode already logged on the chosen date)
  const selectedEpisodesList = useMemo(
    () =>
      selectableEpisodes.filter((ep) => selectedEpNumbers.has(ep.episode_number)),
    [selectableEpisodes, selectedEpNumbers]
  );

  const allSeasonSelected =
    selectableEpisodes.length > 0 &&
    selectedEpisodesList.length === selectableEpisodes.length;

  const toggleEpisode = (epNum: number) => {
    if (alreadyLoggedEpNums.has(epNum)) return;
    setSubmitError(null);
    setSelectedEpNumbers((prev) => {
      const next = new Set(prev);
      if (next.has(epNum)) next.delete(epNum);
      else next.add(epNum);
      return next;
    });
  };

  const handleSelectAllSeason = () => {
    setSubmitError(null);
    if (allSeasonSelected) {
      setSelectedEpNumbers(new Set());
    } else {
      setSelectedEpNumbers(new Set(selectableEpisodes.map((ep) => ep.episode_number)));
    }
  };

  const handleClearEpisodes = () => {
    setSubmitError(null);
    setSelectedEpNumbers(new Set());
  };

  const handleSwitchType = (next: MediaType) => {
    if (next === mediaType) return;
    setMediaType(next);
    setSelectedTitle(null);
    setResults([]);
    setSeasons([]);
    setSelectedSeasonNum(null);
    setSeasonDetailsMap({});
    setSelectedEpNumbers(new Set());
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
      if (movieAlreadyLoggedOnDate) {
        setSubmitError(
          'This Movie Is Already Logged For That Date. Pick A Different Date To Log A Rewatch.'
        );
        return;
      }

      setSaving(true);
      const matchingWatchlistItems = allWatchlistMovieItems.get(selectedTitle.id) || [];

      if (matchingWatchlistItems.length > 0) {
        // Movie exists in one or more Watchlists:
        // Sync directly with movie_watch_logs + mark Watched across ALL Watchlists (zero duplicates).
        const existingLog = mediaLogs.find(
          (l) => l.media_type === 'movie' && l.tmdb_id === selectedTitle.id
        );
        const allWatchedInWatchlists = matchingWatchlistItems.every((i) => i.watched);

        if (!allWatchedInWatchlists || !existingLog?.watched_on) {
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
          onAdded?.(watchedDate);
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

    // TV Series — Multi-Episode Batch Save + Watchlist Episode Sync & Completion Detection
    if (selectedSeasonNum === null || selectedEpisodesList.length === 0) {
      setSubmitError('Please Select At Least One Episode To Add.');
      return;
    }

    setSaving(true);
    const inWatchlist = playlistSeriesIds.has(selectedTitle.id);

    if (inWatchlist) {
      // Partition episodes: unwatched/undated sync straight into episode_progress (zero duplicates);
      // already-watched episodes on a different date preserve original dates and log rewatches manually.
      const epLookup = new Map<string, (typeof episodes)[number]>();
      for (const ep of episodes) {
        if (ep.series_tmdb_id === selectedTitle.id) {
          epLookup.set(`${ep.season_number}:${ep.episode_number}`, ep);
        }
      }

      const toMarkInTracker: TmdbEpisodeDetail[] = [];
      const rewatchEntries: ManualWatchEntryInput[] = [];

      for (const ep of selectedEpisodesList) {
        const existingEp = epLookup.get(`${selectedSeasonNum}:${ep.episode_number}`);
        if (existingEp && existingEp.watched && existingEp.watched_on) {
          rewatchEntries.push({
            media_type: 'tv',
            tmdb_id: selectedTitle.id,
            title: selectedTitle.title,
            poster_path: selectedTitle.poster_path,
            release_date: selectedTitle.release_date,
            season_number: selectedSeasonNum,
            episode_number: ep.episode_number,
            episode_tmdb_id: ep.id,
            episode_name: ep.name,
            still_path: ep.still_path,
            runtime_minutes: ep.runtime,
            watched_on: watchedDate,
          });
        } else {
          toMarkInTracker.push(ep);
        }
      }

      if (toMarkInTracker.length > 0) {
        const trackerRes = await bulkMarkSeasonWatched(
          toMarkInTracker.map((ep) => ({
            series_tmdb_id: selectedTitle.id,
            series_title: selectedTitle.title,
            series_poster_path: selectedTitle.poster_path,
            season_number: selectedSeasonNum,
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

      // Automatic Full-Series Completion Detection:
      // Mark the series Watched in ALL Watchlists ONLY when EVERY available episode
      // across EVERY regular season (season_number > 0) is verified watched.
      const regularSeasons = seasons.filter(
        (s) => s.season_number > 0 && s.episode_count > 0
      );
      if (regularSeasons.length > 0) {
        const watchedSet = new Set<string>();
        for (const ep of episodes) {
          if (ep.series_tmdb_id === selectedTitle.id && ep.watched) {
            watchedSet.add(`${ep.season_number}:${ep.episode_number}`);
          }
        }
        for (const ep of toMarkInTracker) {
          watchedSet.add(`${selectedSeasonNum}:${ep.episode_number}`);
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
            let details = seasonDetailsMap[s.season_number];
            if (!details) {
              try {
                details = await fetchTvSeasonDetails(selectedTitle.id, s.season_number);
              } catch {
                allVerifiedComplete = false;
                break;
              }
            }
            if (details.episodes.length === 0) continue;
            hasAtLeastOneEpisode = true;
            const seasonAllWatched = details.episodes.every((ep) =>
              watchedSet.has(`${s.season_number}:${ep.episode_number}`)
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

    // Series is NOT in any Watchlist: keep existing manual-only behavior.
    const inputs: ManualWatchEntryInput[] = selectedEpisodesList.map((ep) => ({
      media_type: 'tv',
      tmdb_id: selectedTitle.id,
      title: selectedTitle.title,
      poster_path: selectedTitle.poster_path,
      release_date: selectedTitle.release_date,
      season_number: selectedSeasonNum,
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
      ? selectedEpisodesList.length > 0
        ? 3
        : 2
      : 2;

  const steps = isTvMode
    ? [
        { num: 1, label: 'Find Series' },
        { num: 2, label: 'Pick Episodes' },
        { num: 3, label: 'Save Date' },
      ]
    : [
        { num: 1, label: 'Find Movie' },
        { num: 2, label: 'Pick Date' },
      ];

  const submitLabel = saving
    ? 'Saving Entries...'
    : selectedTitle?.media_type === 'tv'
      ? selectedEpisodesList.length === 0
        ? 'Select Episodes To Add'
        : selectedEpisodesList.length === 1
          ? 'Add 1 Episode'
          : `Add ${selectedEpisodesList.length} Episodes`
      : 'Add Movie To Calendar';

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[135] flex items-center justify-center p-2.5 sm:p-5 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-manual-watch-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !saving && onClose()}
            className="absolute inset-0 bg-black/84"
          />

          {/* Modal Shell */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="relative w-full max-w-3xl rounded-[26px] sm:rounded-[30px] border-2 bg-[#0a1211] overflow-hidden max-h-[92vh] flex flex-col min-w-0"
            style={{
              borderColor: `${accentColor}99`,
              boxShadow: `0 1px 0 rgba(255,255,255,0.12) inset, 0 10px 0 0 #060908, 0 36px 80px -16px rgba(0,0,0,0.95)`,
            }}
          >
            {/* Top Accent Rail */}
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

              {/* Step Progress Bar + Type Switcher Row */}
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

                {/* Compact Step Pills */}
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

              {/* Search Input (Step 1) */}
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
                          : 'Find A TV Series To Log Multiple Episodes'}
                      </p>
                      <p className="text-xs text-[#9cb2aa] max-w-md mx-auto leading-relaxed">
                        {mediaType === 'movie'
                          ? 'Search By Title, Pick Your Exact Watch Date, And Sync Directly With Your Calendar And Watchlists.'
                          : 'Select A Series, Pick A Season, Check One Or Many Episodes, Choose Your Watch Date, And Sync With Your Watchlists.'}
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
                          {selectedInWatchlist && (
                            <span className="inline-flex items-center gap-1 font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#ffd13b]/45 bg-[#1b1709] text-[#ffd13b]">
                              <Check size={10} strokeWidth={3} />
                              Syncs With Watchlist
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTitle(null);
                          setSelectedEpNumbers(new Set());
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

                  {/* Duplicate Notice for Movies */}
                  {selectedTitle.media_type === 'movie' && movieAlreadyLoggedOnDate && (
                    <div className="rounded-2xl border-2 border-[#ff7a4d]/70 bg-[#22130e] p-3.5 flex items-start gap-2.5 text-xs text-[#ffd6c5]">
                      <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#ff7a4d]" />
                      <span>
                        This Movie Is Already Logged On {watchedDate}. Pick A Different Date To Log A Rewatch.
                      </span>
                    </div>
                  )}

                  {/* TV Series: Season Picker + Multi-Episode Checkbox List */}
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
                          {/* Season Toolbar */}
                          <div className="rounded-2xl border-2 border-[#2a3e3a] bg-[#0e1716] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3.5 min-w-0">
                            <div className="space-y-1.5 flex-1 min-w-0 sm:max-w-[260px]">
                              <label
                                htmlFor="manual-watch-season"
                                className="block font-mono-num text-[11px] font-bold text-[#20e6d2]"
                              >
                                Select Season
                              </label>
                              <div className="relative">
                                <select
                                  id="manual-watch-season"
                                  value={selectedSeasonNum ?? ''}
                                  onChange={(e) => {
                                    setSelectedSeasonNum(Number(e.target.value));
                                    setSelectedEpNumbers(new Set());
                                    setSubmitError(null);
                                  }}
                                  className="input-3d !py-2.5 !pr-9 text-xs font-semibold appearance-none cursor-pointer [color-scheme:dark]"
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
                                  size={15}
                                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#20e6d2]"
                                />
                              </div>
                            </div>

                            {/* Selection Summary & Bulk Controls */}
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="font-mono-num text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-[#20e6d2]/45 bg-[#0f1f1e] text-[#20e6d2]">
                                {selectedEpisodesList.length} Of {selectableEpisodes.length} Selected
                              </span>
                              <button
                                type="button"
                                disabled={episodesLoading || selectableEpisodes.length === 0}
                                onClick={handleSelectAllSeason}
                                className="btn-3d btn-3d-aqua h-9 px-3 text-[11px]"
                              >
                                <CheckCheck size={14} strokeWidth={2.6} />
                                {allSeasonSelected ? 'Deselect All' : 'Select All Season'}
                              </button>
                              {selectedEpisodesList.length > 0 && (
                                <button
                                  type="button"
                                  onClick={handleClearEpisodes}
                                  className="btn-3d btn-3d-surface h-9 px-3 text-[11px]"
                                >
                                  Clear Selection
                                </button>
                              )}
                            </div>
                          </div>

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
                            <div className="space-y-2.5">
                              {alreadyLoggedEpNums.size > 0 && (
                                <p className="text-[11px] text-[#ffd13b] font-medium">
                                  {alreadyLoggedEpNums.size}{' '}
                                  {alreadyLoggedEpNums.size === 1 ? 'Episode Is' : 'Episodes Are'}{' '}
                                  Already Logged On {watchedDate}. Pick A Different Date To Log A Rewatch.
                                </p>
                              )}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[320px] overflow-y-auto clean-scroll pr-1">
                                {activeEpisodes.map((ep) => {
                                  const isAlreadyLogged = alreadyLoggedEpNums.has(
                                    ep.episode_number
                                  );
                                  const isChecked =
                                    !isAlreadyLogged &&
                                    selectedEpNumbers.has(ep.episode_number);
                                  const still = getStillUrl(ep.still_path, 'w300');
                                  const code = formatEpisodeCode(
                                    selectedSeasonNum ?? 0,
                                    ep.episode_number
                                  );

                                  return (
                                    <button
                                      key={ep.id}
                                      type="button"
                                      disabled={isAlreadyLogged}
                                      onClick={() => toggleEpisode(ep.episode_number)}
                                      aria-pressed={isChecked}
                                      className={`w-full text-left rounded-2xl border-2 p-2.5 flex items-start gap-3 transition-all min-w-0 ${
                                        isAlreadyLogged
                                          ? 'border-[#253632] bg-[#0b1312] opacity-55 cursor-not-allowed'
                                          : isChecked
                                            ? 'border-[#20e6d2] bg-[#0e2020] cursor-pointer'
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
                                            : isAlreadyLogged
                                              ? '#1f2e2b'
                                              : 'transparent',
                                          borderColor: isChecked
                                            ? '#0c0f0e'
                                            : isAlreadyLogged
                                              ? '#3a4f4a'
                                              : '#56706a',
                                          color: '#0c0f0e',
                                        }}
                                      >
                                        {(isChecked || isAlreadyLogged) && (
                                          <Check size={13} strokeWidth={3.2} />
                                        )}
                                      </span>

                                      {/* Optional Compact Still Thumbnail */}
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

                                      {/* Episode Details */}
                                      <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[10px]">
                                          <span
                                            className="ink-sharp font-bold px-1.5 py-0.5 rounded border border-[#0c0f0e]"
                                            style={{
                                              backgroundColor: isChecked
                                                ? '#20e6d2'
                                                : '#1a2826',
                                              color: isChecked ? '#0c0f0e' : '#20e6d2',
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
                                          {isAlreadyLogged && (
                                            <span className="font-bold px-1.5 py-0.5 rounded bg-[#1e1a0e] border border-[#ffd13b]/40 text-[#ffd13b]">
                                              Already Logged
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-xs font-semibold text-[#f6f2e8] leading-snug break-words">
                                          {ep.name || `Episode ${ep.episode_number}`}
                                        </p>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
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
                    ? selectedEpisodesList.length > 0
                      ? `Ready To Save ${selectedEpisodesList.length} ${
                          selectedEpisodesList.length === 1 ? 'Episode' : 'Episodes'
                        } For ${watchedDate}.`
                      : 'Check One Or More Episodes Above To Continue.'
                    : `Saves Directly To Calendar & History For ${watchedDate}.`}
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
                      (selectedTitle.media_type === 'movie'
                        ? movieAlreadyLoggedOnDate
                        : seasonsLoading ||
                          episodesLoading ||
                          selectedSeasonNum === null ||
                          selectedEpisodesList.length === 0)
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
