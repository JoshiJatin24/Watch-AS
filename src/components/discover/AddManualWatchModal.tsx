import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  Film,
  Plus,
  Search,
  Tv,
  X,
} from 'lucide-react';
import type {
  MediaType,
  TmdbEpisodeDetail,
  TmdbMediaItem,
  TmdbSeasonDetails,
  TmdbSeasonSummary,
} from '../../types';
import {
  fetchTvSeasonDetails,
  fetchTvSeasonsList,
  getTmdbConfigMessage,
  isTmdbConfigured,
  searchTmdbMedia,
} from '../../lib/tmdb';
import { formatEpisodeCode, getTodayIstIso } from '../../lib/dateTz';
import { formatReleaseYear } from '../../lib/format';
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
  const { playlists } = usePlaylists();
  const {
    episodes,
    mediaLogs,
    manualMissingTable,
    addManualWatchEntry,
  } = useTracker();

  const [mediaType, setMediaType] = useState<MediaType>('movie');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TmdbMediaItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedTitle, setSelectedTitle] = useState<TmdbMediaItem | null>(null);
  const [watchedDate, setWatchedDate] = useState<string>(defaultDate || getTodayIstIso());

  // TV Season & Episode selection state
  const [seasons, setSeasons] = useState<TmdbSeasonSummary[]>([]);
  const [seasonsLoading, setSeasonsLoading] = useState(false);
  const [seasonsError, setSeasonsError] = useState<string | null>(null);
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number | null>(null);
  const [seasonDetailsMap, setSeasonDetailsMap] = useState<Record<number, TmdbSeasonDetails>>({});
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState<string | null>(null);
  const [selectedEpisodeNum, setSelectedEpisodeNum] = useState<number | null>(null);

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
    setWatchedDate(defaultDate && /^\d{4}-\d{2}-\d{2}$/.test(defaultDate) ? defaultDate : getTodayIstIso());
    setSeasons([]);
    setSeasonsError(null);
    setSelectedSeasonNum(null);
    setSeasonDetailsMap({});
    setEpisodesError(null);
    setSelectedEpisodeNum(null);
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
      setSearchError(getTmdbConfigMessage());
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
          setResults(res.slice(0, 16));
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError(err instanceof Error ? err.message : 'TMDB Search Failed.');
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, mediaType, selectedTitle]);

  // Load seasons when a TV series is selected
  useEffect(() => {
    if (!open || !selectedTitle || selectedTitle.media_type !== 'tv') return;
    if (!isTmdbConfigured) {
      setSeasonsError(getTmdbConfigMessage());
      return;
    }

    const controller = new AbortController();
    setSeasonsLoading(true);
    setSeasonsError(null);
    setSeasons([]);
    setSelectedSeasonNum(null);
    setSeasonDetailsMap({});
    setSelectedEpisodeNum(null);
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
            err instanceof Error ? err.message : 'Could Not Load Seasons From TMDB.'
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
      const existingEps = seasonDetailsMap[selectedSeasonNum].episodes;
      setSelectedEpisodeNum((prev) =>
        prev !== null && existingEps.some((e) => e.episode_number === prev)
          ? prev
          : existingEps[0]?.episode_number ?? null
      );
      return;
    }

    const controller = new AbortController();
    const targetSeason = selectedSeasonNum;
    setEpisodesLoading(true);
    setEpisodesError(null);
    setSelectedEpisodeNum(null);

    fetchTvSeasonDetails(selectedTitle.id, targetSeason, controller.signal)
      .then((details) => {
        if (controller.signal.aborted) return;
        setSeasonDetailsMap((prev) => ({ ...prev, [targetSeason]: details }));
        setSelectedEpisodeNum(details.episodes[0]?.episode_number ?? null);
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setEpisodesError(
            err instanceof Error ? err.message : 'Could Not Load Episodes From TMDB.'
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

  const selectedEpisode: TmdbEpisodeDetail | null = useMemo(() => {
    if (selectedEpisodeNum === null) return null;
    return activeEpisodes.find((e) => e.episode_number === selectedEpisodeNum) || null;
  }, [activeEpisodes, selectedEpisodeNum]);

  // Precompute active playlist watched keys so we also prevent accidental same-date
  // duplicates against existing playlist-generated Calendar/History entries.
  const { playlistWatchedMovies, playlistSeriesIds } = useMemo(() => {
    const movies = new Set<number>();
    const series = new Set<number>();
    for (const pl of playlists) {
      for (const item of pl.items) {
        if (item.media_type === 'movie' && item.watched) movies.add(item.tmdb_id);
        if (item.media_type === 'tv') series.add(item.tmdb_id);
      }
    }
    return { playlistWatchedMovies: movies, playlistSeriesIds: series };
  }, [playlists]);

  const handleSwitchType = (next: MediaType) => {
    if (next === mediaType) return;
    setMediaType(next);
    setSelectedTitle(null);
    setResults([]);
    setSeasons([]);
    setSelectedSeasonNum(null);
    setSeasonDetailsMap({});
    setSelectedEpisodeNum(null);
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
      // Check against existing playlist-logged watch on the exact same date
      const sameDatePlaylistMovie = mediaLogs.some(
        (log) =>
          log.media_type === 'movie' &&
          log.tmdb_id === selectedTitle.id &&
          log.watched_on?.slice(0, 10) === watchedDate &&
          playlistWatchedMovies.has(log.tmdb_id)
      );
      if (sameDatePlaylistMovie) {
        setSubmitError(
          'This Movie Is Already Logged For That Date From Your Playlist. Pick A Different Date To Log A Rewatch.'
        );
        return;
      }

      setSaving(true);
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
        setSubmitError(res.error);
        return;
      }
      onAdded?.(watchedDate);
      onClose();
      return;
    }

    // TV Series Episode
    if (selectedSeasonNum === null || !selectedEpisode) {
      setSubmitError('Please Select Both A Season And An Episode.');
      return;
    }

    const sameDatePlaylistEp = episodes.some(
      (ep) =>
        ep.watched &&
        playlistSeriesIds.has(ep.series_tmdb_id) &&
        ep.series_tmdb_id === selectedTitle.id &&
        ep.season_number === selectedSeasonNum &&
        ep.episode_number === selectedEpisode.episode_number &&
        ep.watched_on?.slice(0, 10) === watchedDate
    );
    if (sameDatePlaylistEp) {
      setSubmitError(
        'This Episode Is Already Logged For That Date From Your Playlist. Pick A Different Date To Log A Rewatch.'
      );
      return;
    }

    setSaving(true);
    const res = await addManualWatchEntry({
      media_type: 'tv',
      tmdb_id: selectedTitle.id,
      title: selectedTitle.title,
      poster_path: selectedTitle.poster_path,
      release_date: selectedTitle.release_date,
      season_number: selectedSeasonNum,
      episode_number: selectedEpisode.episode_number,
      episode_tmdb_id: selectedEpisode.id,
      episode_name: selectedEpisode.name,
      still_path: selectedEpisode.still_path,
      runtime_minutes: selectedEpisode.runtime,
      watched_on: watchedDate,
    });
    setSaving(false);

    if (res.error) {
      setSubmitError(res.error);
      return;
    }
    onAdded?.(watchedDate);
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[135] flex items-center justify-center p-3 sm:p-5 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-manual-watch-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !saving && onClose()}
            className="absolute inset-0 bg-black/82"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: 'spring', stiffness: 390, damping: 28 }}
            className="relative w-full max-w-2xl rounded-[28px] border-2 border-[#c8ff2e]/65 bg-[#0c1413] overflow-hidden max-h-[90vh] flex flex-col"
            style={{
              boxShadow:
                '0 1px 0 rgba(255,255,255,0.14) inset, 0 8px 0 0 #070a09, 0 32px 76px -14px rgba(0,0,0,0.92), 0 0 42px -12px rgba(200,255,46,0.4)',
            }}
          >
            {/* Pinned Header */}
            <div className="shrink-0 p-5 sm:p-6 border-b-2 border-[#2a3f3a] bg-[#0a1010] space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-mono-num text-[10.5px] font-bold tracking-[0.14em] text-[#c8ff2e]">
                    Manual Watch Log
                  </p>
                  <h2
                    id="add-manual-watch-title"
                    className="mt-0.5 font-display font-black text-xl sm:text-2xl text-[#f6f2e8]"
                  >
                    Add Watched Title
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  aria-label="Close Add Watched Title Dialog"
                  className="btn-3d btn-3d-surface w-9 h-9 !p-0 shrink-0"
                >
                  <X size={17} />
                </button>
              </div>

              {/* Media Type Toggle */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSwitchType('movie')}
                  className={`btn-3d h-9 px-4 text-xs tracking-wider ${
                    mediaType === 'movie' ? 'btn-3d-lime' : 'btn-3d-surface'
                  }`}
                >
                  <Film size={14} strokeWidth={2.6} />
                  Movie
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchType('tv')}
                  className={`btn-3d h-9 px-4 text-xs tracking-wider ${
                    mediaType === 'tv' ? 'btn-3d-aqua' : 'btn-3d-surface'
                  }`}
                >
                  <Tv size={14} strokeWidth={2.6} />
                  TV Series
                </button>
              </div>

              {/* Search Input (when choosing a title) */}
              {!selectedTitle && (
                <div className="relative">
                  <Search
                    size={17}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]"
                  />
                  <input
                    ref={inputRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={
                      mediaType === 'movie'
                        ? 'Search Movie On TMDB...'
                        : 'Search TV Series On TMDB...'
                    }
                    className="input-3d !pl-11"
                  />
                </div>
              )}
            </div>

            {/* Scrollable Body */}
            <div className="clean-scroll flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
              {manualMissingTable && (
                <div
                  role="alert"
                  className="rounded-2xl border-2 border-[#ffd13b] bg-[#1e190b] p-3.5 flex items-start gap-2.5 text-xs text-[#ffe68a]"
                >
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>
                    Run <code>supabase/migrations/009_manual_watch_entries.sql</code> In Your
                    Supabase SQL Editor To Enable Saving Manual Watch Entries.
                  </span>
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="rounded-2xl border-2 border-[#e63946] bg-[#241013] p-3.5 flex items-start gap-2.5 text-xs font-medium text-[#ffe3e6]"
                >
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#ff6b7a]" />
                  <span>{submitError}</span>
                </div>
              )}

              {!selectedTitle ? (
                <>
                  {query.trim().length < 2 && (
                    <div className="py-10 text-center space-y-2">
                      <p className="font-display font-bold text-sm sm:text-base text-[#f6f2e8]">
                        {mediaType === 'movie'
                          ? 'Search For A Movie To Log'
                          : 'Search For A TV Series To Log An Episode'}
                      </p>
                      <p className="text-xs text-[#a9bbb3] max-w-sm mx-auto">
                        This Adds Directly To Your Watch Calendar And Watch History Without
                        Modifying Any Playlist.
                      </p>
                    </div>
                  )}

                  {searching && <CinemaLoader compact label="Searching TMDB" />}

                  {!searching && searchError && (
                    <div className="rounded-2xl border-2 border-[#ff5a26] bg-[#22120e] p-4 text-xs text-[#ffd6c5]">
                      {searchError}
                    </div>
                  )}

                  {!searching && !searchError && query.trim().length >= 2 && results.length === 0 && (
                    <div className="py-10 text-center text-sm text-[#cdd8d1]">
                      No Matches Found On TMDB For &ldquo;{query.trim()}&rdquo;.
                    </div>
                  )}

                  {!searching && !searchError && results.length > 0 && (
                    <div className="space-y-2.5">
                      {results.map((media) => (
                        <button
                          key={`${media.media_type}-${media.id}`}
                          type="button"
                          onClick={() => {
                            setSelectedTitle(media);
                            setSubmitError(null);
                          }}
                          className="w-full text-left rounded-2xl border-2 border-[#2f4540] bg-[#101918] hover:border-[#c8ff2e] p-3 flex items-center justify-between gap-3.5 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div className="shrink-0 w-11 aspect-[2/3] rounded-lg overflow-hidden border border-[#0c0f0e]">
                              <PosterArtwork
                                posterPath={media.poster_path}
                                title={media.title}
                                mediaType={media.media_type}
                                size="w185"
                                className="w-full h-full"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="font-display font-bold text-sm text-[#f6f2e8] truncate">
                                {media.title}
                              </p>
                              <div className="mt-1 flex items-center gap-2 font-mono-num text-[11px]">
                                <span
                                  className="ink-sharp px-1.5 py-0.5 rounded border border-[#0c0f0e] text-[10px] font-bold"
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
                                <span className="text-[#b5c4be]">
                                  {formatReleaseYear(media.release_date)}
                                </span>
                              </div>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono-num text-[10px] font-bold px-2.5 py-1 rounded-lg border border-[#354a45] text-[#c8ff2e]">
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
                  className="space-y-5"
                >
                  {/* Selected Title Summary Card */}
                  <div className="rounded-2xl border-2 border-[#354a45] bg-[#101918] p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="shrink-0 w-12 aspect-[2/3] rounded-lg overflow-hidden border border-[#0c0f0e]">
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
                            backgroundColor:
                              selectedTitle.media_type === 'tv'
                                ? 'var(--accent-aqua)'
                                : 'var(--accent-lime)',
                            color: '#0c0f0e',
                          }}
                        >
                          {selectedTitle.media_type === 'tv' ? (
                            <Tv size={10} />
                          ) : (
                            <Film size={10} />
                          )}
                          {selectedTitle.media_type === 'tv' ? 'TV Series' : 'Movie'}
                        </span>
                        <p className="font-display font-bold text-sm sm:text-base text-[#f6f2e8] line-clamp-1">
                          {selectedTitle.title}
                        </p>
                        <p className="font-mono-num text-[11px] text-[#9eb2aa]">
                          {formatReleaseYear(selectedTitle.release_date)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTitle(null);
                        setSubmitError(null);
                      }}
                      className="btn-3d btn-3d-surface h-8 px-3 text-[10.5px] shrink-0"
                    >
                      Change
                    </button>
                  </div>

                  {/* Season & Episode Pickers for TV Series */}
                  {selectedTitle.media_type === 'tv' && (
                    <div className="space-y-4">
                      {seasonsLoading && (
                        <CinemaLoader compact label="Loading Seasons From TMDB" />
                      )}

                      {!seasonsLoading && seasonsError && (
                        <div className="rounded-xl border-2 border-[#e63946] bg-[#210d10] p-3 text-xs text-[#ffe3e6]">
                          {seasonsError}
                        </div>
                      )}

                      {!seasonsLoading && !seasonsError && seasons.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {/* Season Selector */}
                          <div className="space-y-1.5">
                            <label
                              htmlFor="manual-watch-season"
                              className="block font-mono-num text-[11px] font-bold text-[#20e6d2]"
                            >
                              Season
                            </label>
                            <div className="relative">
                              <select
                                id="manual-watch-season"
                                value={selectedSeasonNum ?? ''}
                                onChange={(e) => {
                                  const nextVal = Number(e.target.value);
                                  setSelectedSeasonNum(nextVal);
                                  setSelectedEpisodeNum(null);
                                  setSubmitError(null);
                                }}
                                className="input-3d !py-2.5 !pr-9 text-xs font-medium appearance-none cursor-pointer [color-scheme:dark]"
                              >
                                {seasons.map((s) => (
                                  <option key={s.id} value={s.season_number}>
                                    {s.season_number > 0
                                      ? `Season ${s.season_number} (${s.episode_count} Ep)`
                                      : `Specials (${s.episode_count} Ep)`}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown
                                size={15}
                                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#20e6d2]"
                              />
                            </div>
                          </div>

                          {/* Episode Selector */}
                          <div className="space-y-1.5">
                            <label
                              htmlFor="manual-watch-episode"
                              className="block font-mono-num text-[11px] font-bold text-[#20e6d2]"
                            >
                              Episode
                            </label>
                            {episodesLoading ? (
                              <div className="input-3d !py-2.5 text-xs text-[#a9bbb3]">
                                Loading Episodes...
                              </div>
                            ) : episodesError ? (
                              <div className="rounded-xl border border-[#e63946] bg-[#210d10] p-2.5 text-[11px] text-[#ffe3e6]">
                                {episodesError}
                              </div>
                            ) : (
                              <div className="relative">
                                <select
                                  id="manual-watch-episode"
                                  value={selectedEpisodeNum ?? ''}
                                  onChange={(e) => {
                                    setSelectedEpisodeNum(Number(e.target.value));
                                    setSubmitError(null);
                                  }}
                                  className="input-3d !py-2.5 !pr-9 text-xs font-medium appearance-none cursor-pointer [color-scheme:dark]"
                                >
                                  {activeEpisodes.map((ep) => (
                                    <option key={ep.id} value={ep.episode_number}>
                                      {formatEpisodeCode(
                                        selectedSeasonNum ?? 0,
                                        ep.episode_number
                                      )}{' '}
                                      – {ep.name}
                                    </option>
                                  ))}
                                </select>
                                <ChevronDown
                                  size={15}
                                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#20e6d2]"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {!seasonsLoading && !seasonsError && seasons.length === 0 && (
                        <p className="text-xs text-[#a9bbb3]">
                          No Season Information Found On TMDB For This Series.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Date Picker */}
                  <div className="space-y-1.5">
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
                </form>
              )}
            </div>

            {/* Pinned Footer */}
            {selectedTitle && (
              <div className="shrink-0 px-5 sm:px-6 py-4 border-t-2 border-[#2a3f3a] bg-[#0a1010] flex flex-wrap items-center justify-end gap-2.5">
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
                    (selectedTitle.media_type === 'tv' &&
                      (seasonsLoading ||
                        episodesLoading ||
                        selectedSeasonNum === null ||
                        !selectedEpisode))
                  }
                  className={`btn-3d h-10 px-5 text-xs ${
                    selectedTitle.media_type === 'tv' ? 'btn-3d-aqua' : 'btn-3d-lime'
                  }`}
                >
                  <Plus size={14} strokeWidth={3} />
                  {saving ? 'Adding...' : 'Add To Calendar & History'}
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
