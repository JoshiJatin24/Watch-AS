import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  Clock,
  Film,
  Filter,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Tv,
  User,
  X,
} from 'lucide-react';
import type {
  MediaType,
  PersonCreditItem,
  RecommendationBadgeKind,
  ScoredRecommendation,
  TmdbDetailedMetadata,
  TmdbMediaItem,
  TmdbPersonDetails,
  TmdbPersonSearchItem,
} from '../../types';
import {
  fetchMediaDetailedMetadata,
  fetchPersonCombinedCredits,
  fetchPersonDetails,
  getBackdropUrl,
  getPosterUrl,
  getTmdbConfigMessage,
  isTmdbConfigured,
  searchTmdbMedia,
  searchTmdbPeople,
} from '../../lib/tmdb';
import { formatReleaseDate, formatReleaseYear, GENRE_MAP, toTitleCase } from '../../lib/format';
import {
  generateHybridRecommendations,
  mediaKey,
  type HybridEngineOutput,
} from '../../lib/recommendationEngine';
import { computeLifetimeWatchStats, useWatchedMetadata } from '../../lib/watchedLibrary';
import { usePlaylists } from '../../context/PlaylistContext';
import { PosterArtwork } from '../PosterArtwork';
import { CinemaLoader } from '../CinemaLoader';
import { PersonFilmographyView } from './PersonFilmographyView';

interface SuggestorTabProps {
  onAddMediaToPlaylist: (media: TmdbMediaItem) => void;
}

const BADGE_META: Record<
  RecommendationBadgeKind,
  { label: string; bg: string; glow: string }
> = {
  hybrid: {
    label: 'Hybrid Match',
    bg: 'var(--accent-lime)',
    glow: 'var(--accent-lime-glow)',
  },
  seed: {
    label: 'Seed Match',
    bg: 'var(--accent-gold)',
    glow: 'var(--accent-gold-glow)',
  },
  taste: {
    label: 'Taste Match',
    bg: 'var(--accent-tangerine)',
    glow: 'var(--accent-tangerine-glow)',
  },
  discovery: {
    label: 'Discovery',
    bg: 'var(--accent-aqua)',
    glow: 'var(--accent-aqua-glow)',
  },
};

const SuggestionSkeletonGrid: React.FC<{ stage?: string }> = ({ stage }) => (
  <div className="space-y-4">
    {stage && (
      <div className="flex items-center justify-center gap-2.5 font-mono-num text-xs text-[#ffd13b]">
        <Loader2 size={15} className="animate-spin" />
        <span>{stage}</span>
      </div>
    )}
    <div
      className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      aria-hidden="true"
    >
      {Array.from({ length: 8 }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-3 space-y-3"
        >
          <div className="skeleton-cinema w-full aspect-[2/3] rounded-xl" />
          <div className="skeleton-cinema h-4 w-4/5 rounded-md" />
          <div className="skeleton-cinema h-3 w-full rounded-md" />
          <div className="skeleton-cinema h-3 w-3/4 rounded-md" />
          <div className="skeleton-cinema h-10 w-full rounded-lg" />
        </div>
      ))}
    </div>
  </div>
);

export const SuggestorTab: React.FC<SuggestorTabProps> = ({ onAddMediaToPlaylist }) => {
  const { playlists } = usePlaylists();

  // Single source of truth: watched titles derived live from all playlists
  const watchedStats = useMemo(() => computeLifetimeWatchStats(playlists), [playlists]);
  const { metadataMap } = useWatchedMetadata(watchedStats.watchedTitles);
  const watchedSignature = useMemo(
    () =>
      Array.from(watchedStats.watchedKeys)
        .sort()
        .join('|'),
    [watchedStats.watchedKeys]
  );

  // Search state
  const [query, setQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<'all' | MediaType | 'person'>('all');
  const [suggestions, setSuggestions] = useState<TmdbMediaItem[]>([]);
  const [personSuggestions, setPersonSuggestions] = useState<TmdbPersonSearchItem[]>([]);
  const [searchResults, setSearchResults] = useState<TmdbMediaItem[]>([]);
  const [personResults, setPersonResults] = useState<TmdbPersonSearchItem[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showSearchGrid, setShowSearchGrid] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Selected seed title & hybrid engine results
  const [selectedTitle, setSelectedTitle] = useState<TmdbMediaItem | null>(null);
  const [selectedMeta, setSelectedMeta] = useState<TmdbDetailedMetadata | null>(null);
  const [engineOutput, setEngineOutput] = useState<HybridEngineOutput | null>(null);
  const [recLoading, setRecLoading] = useState(false);
  const [recStage, setRecStage] = useState<string>('');
  const [recError, setRecError] = useState<string | null>(null);

  // Selected actor / director state
  const [selectedPerson, setSelectedPerson] = useState<TmdbPersonDetails | null>(null);
  const [personCredits, setPersonCredits] = useState<PersonCreditItem[]>([]);
  const [personLoading, setPersonLoading] = useState(false);
  const [personError, setPersonError] = useState<string | null>(null);

  // Result controls
  const [resultMediaFilter, setResultMediaFilter] = useState<'all' | MediaType>('all');
  const [excludePlaylistId, setExcludePlaylistId] = useState<string>('none');
  const [detailModalRec, setDetailModalRec] = useState<ScoredRecommendation | null>(null);
  const [detailModalMeta, setDetailModalMeta] = useState<TmdbDetailedMetadata | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recSectionRef = useRef<HTMLDivElement>(null);
  const runIdRef = useRef(0);
  const selectSeqRef = useRef(0);
  const personSelectSeqRef = useRef(0);
  const scrollTimerRef = useRef<number | null>(null);
  const lastWatchedSigRef = useRef(watchedSignature);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  // Close detail modal on Escape
  useEffect(() => {
    if (!detailModalRec) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailModalRec(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailModalRec]);

  // Debounced live search suggestions while typing (supports Movies, Series, Actors & Directors)
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setPersonSuggestions([]);
      setSearchError(null);
      setSearching(false);
      return;
    }

    if (!isTmdbConfigured) {
      setSearchError(getTmdbConfigMessage());
      setSuggestions([]);
      setPersonSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        if (searchFilter === 'person') {
          const people = await searchTmdbPeople(trimmed, controller.signal);
          if (controller.signal.aborted) return;
          setSuggestions([]);
          setPersonSuggestions(people.slice(0, 8));
          if (showSearchGrid) {
            setSearchResults([]);
            setPersonResults(people.slice(0, 16));
          }
        } else if (searchFilter === 'all') {
          const [mediaRes, peopleRes] = await Promise.allSettled([
            searchTmdbMedia(trimmed, 'all', controller.signal),
            searchTmdbPeople(trimmed, controller.signal),
          ]);
          if (controller.signal.aborted) return;
          const mediaList = mediaRes.status === 'fulfilled' ? mediaRes.value : [];
          const peopleList = peopleRes.status === 'fulfilled' ? peopleRes.value : [];
          setSuggestions(mediaList.slice(0, 6));
          setPersonSuggestions(peopleList.slice(0, 4));
          if (showSearchGrid) {
            setSearchResults(mediaList.slice(0, 16));
            setPersonResults(peopleList.slice(0, 6));
          }
        } else {
          const res = await searchTmdbMedia(trimmed, searchFilter, controller.signal);
          if (controller.signal.aborted) return;
          setSuggestions(res.slice(0, 8));
          setPersonSuggestions([]);
          if (showSearchGrid) {
            setSearchResults(res.slice(0, 20));
            setPersonResults([]);
          }
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError(err instanceof Error ? err.message : 'TMDB Search Failed.');
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchFilter, showSearchGrid]);

  const runEngine = useCallback(
    async (
      seed: TmdbMediaItem,
      seedMetaHint: TmdbDetailedMetadata | null,
      bypassCache = false
    ) => {
      if (!isTmdbConfigured) {
        setRecError(getTmdbConfigMessage());
        return;
      }

      const thisRun = ++runIdRef.current;
      setRecLoading(true);
      setRecError(null);
      setRecStage('Analyzing Starting Title Metadata...');

      try {
        const output = await generateHybridRecommendations({
          seed,
          seedMeta: seedMetaHint,
          watchedTitles: watchedStats.watchedTitles,
          metadataMap,
          bypassCache,
          targetCount: 16,
          onProgress: (stage) => {
            if (runIdRef.current === thisRun) setRecStage(stage);
          },
        });

        if (runIdRef.current !== thisRun) return;
        setEngineOutput(output);
      } catch (err) {
        if (runIdRef.current !== thisRun) return;
        setRecError(
          err instanceof Error
            ? err.message
            : 'Could Not Generate Recommendations From TMDB.'
        );
      } finally {
        if (runIdRef.current === thisRun) {
          setRecLoading(false);
          setRecStage('');
        }
      }
    },
    [watchedStats.watchedTitles, metadataMap]
  );

  // Automatically adapt recommendations if the user toggles watched status in any playlist
  useEffect(() => {
    if (lastWatchedSigRef.current === watchedSignature) return;
    lastWatchedSigRef.current = watchedSignature;
    if (selectedTitle) {
      void runEngine(selectedTitle, selectedMeta, false);
    }
  }, [watchedSignature, selectedTitle, selectedMeta, runEngine]);

  const handleSelectTitle = useCallback(
    async (item: TmdbMediaItem) => {
      const seq = ++selectSeqRef.current;
      setShowDropdown(false);
      setShowSearchGrid(false);
      setSelectedPerson(null);
      setPersonCredits([]);
      setPersonError(null);
      setSelectedTitle(item);
      setSelectedMeta(null);
      setEngineOutput(null);
      setQuery(item.title);
      setResultMediaFilter('all');

      let richMeta: TmdbDetailedMetadata | null = null;
      try {
        richMeta = await fetchMediaDetailedMetadata(item.id, item.media_type);
        if (seq !== selectSeqRef.current) return;
        setSelectedMeta(richMeta);
      } catch {
        // Engine will gracefully proceed with base info
      }

      if (seq !== selectSeqRef.current) return;
      void runEngine(item, richMeta, false);

      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
      scrollTimerRef.current = window.setTimeout(() => {
        scrollTimerRef.current = null;
        recSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    },
    [runEngine]
  );

  const handleSelectPerson = useCallback(async (personItem: TmdbPersonSearchItem) => {
    const seq = ++personSelectSeqRef.current;
    setShowDropdown(false);
    setShowSearchGrid(false);
    setSelectedTitle(null);
    setSelectedMeta(null);
    setEngineOutput(null);
    setQuery(personItem.name);
    setPersonError(null);
    setPersonLoading(true);
    setPersonCredits([]);
    setSelectedPerson({
      id: personItem.id,
      name: personItem.name,
      biography: '',
      profile_path: personItem.profile_path,
      known_for_department: personItem.known_for_department,
      birthday: null,
      place_of_birth: null,
      popularity: personItem.popularity,
    });

    try {
      const [detailsRes, creditsRes] = await Promise.allSettled([
        fetchPersonDetails(personItem.id),
        fetchPersonCombinedCredits(personItem.id, undefined, personItem.name),
      ]);
      if (seq !== personSelectSeqRef.current) return;
      if (detailsRes.status === 'fulfilled') {
        setSelectedPerson(detailsRes.value);
        // If canonical TMDB name differs slightly from search item name, re-filter with exact name only if needed
        const resolvedName = detailsRes.value.name;
        if (
          resolvedName &&
          resolvedName.toLowerCase() !== personItem.name.toLowerCase()
        ) {
          const refetched = await fetchPersonCombinedCredits(
            personItem.id,
            undefined,
            resolvedName
          ).catch(() => null);
          if (seq !== personSelectSeqRef.current) return;
          if (refetched) {
            setPersonCredits(refetched);
            return;
          }
        }
      }
      if (creditsRes.status === 'fulfilled') {
        setPersonCredits(creditsRes.value);
      } else {
        setPersonError('Could Not Load Filmography Credits From TMDB.');
      }
    } catch (err) {
      if (seq !== personSelectSeqRef.current) return;
      setPersonError(
        err instanceof Error ? err.message : 'Could Not Load Person Details.'
      );
    } finally {
      if (seq === personSelectSeqRef.current) {
        setPersonLoading(false);
      }
    }
  }, []);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearchError('Enter At Least 2 Characters To Search TMDB.');
      return;
    }
    if (!isTmdbConfigured) {
      setSearchError(getTmdbConfigMessage());
      return;
    }

    setShowDropdown(false);
    setShowSearchGrid(true);
    setSearching(true);
    setSearchError(null);

    try {
      if (searchFilter === 'person') {
        const people = await searchTmdbPeople(trimmed);
        setSearchResults([]);
        setPersonResults(people.slice(0, 16));
        setPersonSuggestions(people.slice(0, 8));
      } else if (searchFilter === 'all') {
        const [mediaRes, peopleRes] = await Promise.allSettled([
          searchTmdbMedia(trimmed, 'all'),
          searchTmdbPeople(trimmed),
        ]);
        const mediaList = mediaRes.status === 'fulfilled' ? mediaRes.value : [];
        const peopleList = peopleRes.status === 'fulfilled' ? peopleRes.value : [];
        setSearchResults(mediaList.slice(0, 16));
        setPersonResults(peopleList.slice(0, 6));
        setSuggestions(mediaList.slice(0, 6));
        setPersonSuggestions(peopleList.slice(0, 4));
      } else {
        const res = await searchTmdbMedia(trimmed, searchFilter);
        setSearchResults(res.slice(0, 20));
        setPersonResults([]);
        setSuggestions(res.slice(0, 8));
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'TMDB Search Failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleClearSearch = () => {
    setQuery('');
    setSuggestions([]);
    setPersonSuggestions([]);
    setSearchResults([]);
    setPersonResults([]);
    setShowDropdown(false);
    setShowSearchGrid(false);
    setSearchError(null);
    inputRef.current?.focus();
  };

  const handleOpenDetails = async (rec: ScoredRecommendation) => {
    setDetailModalRec(rec);
    setDetailModalMeta(rec.meta);
    if (rec.meta) return;
    setDetailLoading(true);
    try {
      const meta = await fetchMediaDetailedMetadata(rec.item.id, rec.item.media_type);
      setDetailModalMeta(meta);
    } catch {
      // Keep base item info
    } finally {
      setDetailLoading(false);
    }
  };

  const excludedPlaylistKeys = useMemo(() => {
    if (excludePlaylistId === 'none') return new Set<string>();
    const pl = playlists.find((p) => p.id === excludePlaylistId);
    if (!pl) return new Set<string>();
    return new Set(pl.items.map((item) => mediaKey(item.media_type, item.tmdb_id)));
  }, [excludePlaylistId, playlists]);

  const visibleRecommendations = useMemo(() => {
    const list = engineOutput?.recommendations ?? [];
    return list.filter((rec) => {
      const key = mediaKey(rec.item.media_type, rec.item.id);
      // Always exclude watched titles live (even before re-running engine)
      if (watchedStats.watchedKeys.has(key)) return false;
      if (selectedTitle && key === mediaKey(selectedTitle.media_type, selectedTitle.id)) {
        return false;
      }
      if (resultMediaFilter !== 'all' && rec.item.media_type !== resultMediaFilter) {
        return false;
      }
      if (excludedPlaylistKeys.has(key)) return false;
      return true;
    });
  }, [
    engineOutput,
    watchedStats.watchedKeys,
    selectedTitle,
    resultMediaFilter,
    excludedPlaylistKeys,
  ]);

  const isSeedTv = selectedTitle?.media_type === 'tv';
  const seedAccent = isSeedTv ? 'var(--accent-aqua)' : 'var(--accent-lime)';
  const seedGlow = isSeedTv ? 'var(--accent-aqua-glow)' : 'var(--accent-lime-glow)';
  const seedBackdrop = selectedTitle
    ? getBackdropUrl(selectedMeta?.backdrop_path ?? selectedTitle.backdrop_path, 'w1280')
    : null;

  return (
    <div className="space-y-8">
      {/* ============================================================
          MAIN SUGGESTOR WINDOW — exact /bg-inside.jpg background
          z-30 guarantees live search dropdown always stacks above sibling sections
          ============================================================ */}
      <section className="suggestor-inside-bg relative z-30 rounded-[32px] border-2 border-[#ffd13b]/55 px-5 sm:px-9 lg:px-12 py-10 sm:py-14 overflow-visible">
        {/* Horizontally & vertically centered heading */}
        <div className="flex flex-col items-center justify-center text-center min-h-[78px] sm:min-h-[96px]">
          <h2 className="font-display font-black text-3xl sm:text-5xl leading-[1.08] tracking-[-0.04em] text-[#f6f2e8] headline-extrude">
            What Should I Watch Next?
          </h2>
        </div>

        {/* Media type & People search scope pills */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'movie', label: 'Movies' },
              { id: 'tv', label: 'TV Series' },
              { id: 'person', label: 'Actors & Directors' },
            ] as const
          ).map((tab) => {
            const active = searchFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSearchFilter(tab.id)}
                aria-pressed={active}
                className={`btn-3d h-9 px-4 text-[11px] tracking-wider ${
                  active ? 'btn-3d-lime' : 'btn-3d-surface'
                }`}
              >
                {tab.id === 'movie' && <Film size={13} strokeWidth={2.6} />}
                {tab.id === 'tv' && <Tv size={13} strokeWidth={2.6} />}
                {tab.id === 'person' && <User size={13} strokeWidth={2.6} />}
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Upgraded Cinematic Search Console */}
        <div
          ref={searchContainerRef}
          className="relative mt-6 mx-auto max-w-3xl"
        >
          <form
            onSubmit={(e) => void handleSearchSubmit(e)}
            className="search-console-3d p-2 sm:p-2.5 flex flex-col sm:flex-row items-stretch gap-2"
          >
            <div className="relative flex-1 flex items-center">
              <div
                aria-hidden="true"
                className="shrink-0 ml-1.5 w-10 h-10 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center"
                style={{
                  backgroundColor: 'var(--accent-gold)',
                  color: '#0c0f0e',
                  boxShadow:
                    '0 2px 0 0 var(--accent-gold-rim), 0 0 14px -4px var(--accent-gold-glow)',
                }}
              >
                {searching ? (
                  <Loader2 size={18} strokeWidth={2.6} className="animate-spin" />
                ) : (
                  <Search size={18} strokeWidth={2.8} />
                )}
              </div>

              <input
                ref={inputRef}
                type="text"
                value={query}
                onFocus={() => {
                  if (query.trim().length >= 2) setShowDropdown(true);
                }}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShowDropdown(true);
                }}
                placeholder="Search A Movie, Series, Actor, Or Director..."
                aria-label="Search A Movie, Series, Actor, Or Director"
                className="w-full bg-transparent px-3.5 py-2.5 text-sm sm:text-base font-medium text-[#f6f2e8] placeholder:text-[#a6b8b0] focus:outline-none"
              />

              {query && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Clear Search"
                  title="Clear Search"
                  className="shrink-0 mr-1 w-8 h-8 rounded-lg flex items-center justify-center text-[#cdd8d1] hover:text-[#ffd13b] hover:bg-[#1a2624] transition-colors cursor-pointer"
                >
                  <X size={17} strokeWidth={2.6} />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={searching}
              className="btn-3d btn-3d-lime h-11 sm:h-auto px-6 py-2.5 text-xs sm:text-sm tracking-wider shrink-0"
            >
              <Search size={15} strokeWidth={2.8} />
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {/* Subtle live taste status indicator */}
          {watchedStats.totalTitlesWatched > 0 && (
            <div className="mt-3.5 flex items-center justify-center gap-2 font-mono-num text-[11px] text-[#e2eae5]">
              <Sparkles size={13} className="text-[#c8ff2e]" />
              <span>
                Personalizing With{' '}
                <strong className="text-[#c8ff2e]">
                  {watchedStats.totalTitlesWatched}
                </strong>{' '}
                Unique Watched {watchedStats.totalTitlesWatched === 1 ? 'Title' : 'Titles'}{' '}
                From Your Playlists
              </span>
            </div>
          )}

          {/* Live autocomplete dropdown (Titles + Actors & Directors) */}
          <AnimatePresence>
            {showDropdown && query.trim().length >= 2 && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.99 }}
                transition={{ duration: 0.14 }}
                className="panel-3d-elevated absolute left-0 right-0 mt-3 rounded-2xl overflow-hidden z-[70] max-h-[26rem] overflow-y-auto clean-scroll border-2 border-[#ffd13b]/70 bg-[#0c1413]"
                style={{
                  boxShadow:
                    '0 28px 64px -8px rgba(0, 0, 0, 0.96), 0 0 0 1px rgba(255, 209, 59, 0.35), 0 0 36px -10px rgba(255, 209, 59, 0.48)',
                }}
                role="listbox"
                aria-label="Search Suggestions"
              >
                {searching && suggestions.length === 0 && personSuggestions.length === 0 && (
                  <div className="p-4">
                    <CinemaLoader compact label="Searching TMDB" />
                  </div>
                )}

                {!searching && searchError && (
                  <div className="p-4 text-xs text-[#ff8a96]">{searchError}</div>
                )}

                {!searching &&
                  !searchError &&
                  suggestions.length === 0 &&
                  personSuggestions.length === 0 && (
                    <div className="p-5 text-center text-sm text-[var(--ink-secondary)]">
                      No Titles Or People Matched &ldquo;{query.trim()}&rdquo;.
                    </div>
                  )}

                {/* Matching Actors & Directors */}
                {personSuggestions.map((p) => {
                  const photo = getPosterUrl(p.profile_path, 'w185');
                  const roleDept = toTitleCase(p.known_for_department || 'Cinema');
                  return (
                    <button
                      key={`person-${p.id}`}
                      type="button"
                      onClick={() => void handleSelectPerson(p)}
                      className="w-full px-4 py-3 flex items-center gap-3.5 text-left border-b border-[var(--border-crisp)] last:border-b-0 hover:bg-[#192826] transition-colors cursor-pointer"
                    >
                      <div className="shrink-0 w-10 h-14 rounded-lg overflow-hidden border border-[#ffd13b]/60 bg-[#0e1514] flex items-center justify-center">
                        {photo ? (
                          <img
                            src={photo}
                            alt={p.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <User size={18} className="text-[#ffd13b]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-display font-bold text-sm text-[#f6f2e8] truncate">
                          {toTitleCase(p.name)}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-num text-[11px]">
                          <span
                            className="ink-sharp px-1.5 py-0.5 rounded border border-[#0c0f0e] text-[10px] font-bold"
                            style={{ backgroundColor: 'var(--accent-gold)', color: '#0c0f0e' }}
                          >
                            {roleDept === 'Directing' ? 'Director' : roleDept === 'Acting' ? 'Actor' : roleDept}
                          </span>
                          {p.known_for_titles.length > 0 && (
                            <span className="text-[#cdd8d1] truncate max-w-[260px]">
                              {p.known_for_titles.map((t) => toTitleCase(t)).join(', ')}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono-num text-[10px] font-bold tracking-wider px-2.5 py-1 rounded-lg border border-[#ffd13b]/55 bg-[#12150e] text-[#ffd13b]">
                        Filmography
                      </span>
                    </button>
                  );
                })}

                {/* Matching Movies & Series */}
                {suggestions.map((item) => {
                  const isTv = item.media_type === 'tv';
                  return (
                    <button
                      key={`${item.media_type}-${item.id}`}
                      type="button"
                      onClick={() => void handleSelectTitle(item)}
                      className="w-full px-4 py-3 flex items-center gap-3.5 text-left border-b border-[var(--border-crisp)] last:border-b-0 hover:bg-[#192826] transition-colors cursor-pointer"
                    >
                      <div className="shrink-0 w-10 aspect-[2/3] rounded-lg overflow-hidden border border-[#0c0f0e]">
                        <PosterArtwork
                          posterPath={item.poster_path}
                          title={item.title}
                          mediaType={item.media_type}
                          size="w185"
                          className="w-full h-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-display font-bold text-sm text-[#f6f2e8] truncate">
                          {item.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-num text-[11px]">
                          <span
                            className="ink-sharp px-1.5 py-0.5 rounded border border-[#0c0f0e] text-[10px] font-bold"
                            style={{
                              backgroundColor: isTv
                                ? 'var(--accent-aqua)'
                                : 'var(--accent-tangerine)',
                              color: '#0c0f0e',
                            }}
                          >
                            {isTv ? 'TV Series' : 'Movie'}
                          </span>
                          <span className="text-[#cdd8d1]">
                            {formatReleaseYear(item.release_date)}
                          </span>
                          {item.vote_average > 0 && (
                            <span className="text-[#ffd13b] font-bold">
                              {item.vote_average.toFixed(1)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono-num text-[10px] font-bold tracking-wider px-2.5 py-1 rounded-lg border border-[#c8ff2e]/55 bg-[#0e1615] text-[#c8ff2e]">
                        Select
                      </span>
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {searchError && !showDropdown && (
          <div
            role="alert"
            className="mt-5 mx-auto max-w-3xl rounded-xl border-2 border-[#e63946] bg-[#e63946]/18 px-4 py-3 text-xs text-[#f6f2e8] text-center"
          >
            {searchError}
          </div>
        )}
      </section>

      {/* ============================================================
          MATCHING SEARCH RESULTS PICKER (when user submits Search)
          ============================================================ */}
      <AnimatePresence>
        {showSearchGrid && (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="insights-cinema-bg relative z-10 rounded-[28px] p-5 sm:p-7 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono-num text-[11px] font-bold tracking-[0.14em] text-[#ffd13b]">
                  Select The Exact Match
                </p>
                <h3 className="mt-0.5 font-display font-black text-xl text-[#f6f2e8]">
                  Matches For &ldquo;{query.trim()}&rdquo; (
                  {searchResults.length + personResults.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSearchGrid(false)}
                className="btn-3d btn-3d-surface px-3.5 py-2 text-[11px]"
              >
                <X size={14} />
                Hide Matches
              </button>
            </div>

            {searching ? (
              <CinemaLoader compact label="Searching TMDB Catalog" />
            ) : searchResults.length === 0 && personResults.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-[var(--border-strong)] p-8 text-center text-sm text-[var(--ink-secondary)]">
                No Matching Titles Or People Found On TMDB. Try Another Query Or Switch
                Filters.
              </div>
            ) : (
              <div className="space-y-6">
                {personResults.length > 0 && (
                  <div className="space-y-3">
                    <p className="font-mono-num text-[11px] font-bold text-[#ffd13b]">
                      Actors &amp; Directors ({personResults.length})
                    </p>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {personResults.map((p) => {
                        const photo = getPosterUrl(p.profile_path, 'w185');
                        const dept = toTitleCase(p.known_for_department || 'Cinema');
                        return (
                          <button
                            key={`grid-person-${p.id}`}
                            type="button"
                            onClick={() => void handleSelectPerson(p)}
                            className="group rounded-2xl border-2 border-[#ffd13b]/45 bg-[#12160f]/92 p-3 flex items-center gap-3.5 text-left transition-[transform,border-color] duration-150 hover:-translate-y-1 hover:border-[#ffd13b] cursor-pointer"
                            style={{ boxShadow: '0 4px 0 0 #070a09' }}
                          >
                            <div className="shrink-0 w-14 h-20 rounded-xl overflow-hidden border-2 border-[#0c0f0e] bg-[#0e1514] flex items-center justify-center">
                              {photo ? (
                                <img
                                  src={photo}
                                  alt={p.name}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                />
                              ) : (
                                <User size={24} className="text-[#ffd13b]" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="font-display font-bold text-sm text-[#f6f2e8] line-clamp-1 group-hover:text-[#ffd13b]">
                                {toTitleCase(p.name)}
                              </p>
                              <span
                                className="inline-block ink-sharp px-1.5 py-0.5 rounded border border-[#0c0f0e] font-mono-num text-[10px] font-bold"
                                style={{
                                  backgroundColor: 'var(--accent-gold)',
                                  color: '#0c0f0e',
                                }}
                              >
                                {dept === 'Directing'
                                  ? 'Director'
                                  : dept === 'Acting'
                                    ? 'Actor'
                                    : dept}
                              </span>
                              {p.known_for_titles.length > 0 && (
                                <p className="text-[11px] text-[#a9bbb3] line-clamp-2">
                                  {p.known_for_titles.map((t) => toTitleCase(t)).join(', ')}
                                </p>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {searchResults.length > 0 && (
                  <div className="space-y-3">
                    {personResults.length > 0 && (
                      <p className="font-mono-num text-[11px] font-bold text-[#c8ff2e]">
                        Movies &amp; Series ({searchResults.length})
                      </p>
                    )}
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {searchResults.map((item) => {
                  const isTv = item.media_type === 'tv';
                  return (
                    <button
                      key={`${item.media_type}-${item.id}`}
                      type="button"
                      onClick={() => void handleSelectTitle(item)}
                      className="group rounded-2xl border-2 border-[var(--border-strong)] bg-[#0e1615]/92 p-3 flex items-center gap-3.5 text-left transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-1 hover:border-[#ffd13b] cursor-pointer"
                      style={{ boxShadow: '0 4px 0 0 #070a09' }}
                    >
                      <div className="shrink-0 w-14 aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#0c0f0e]">
                        <PosterArtwork
                          posterPath={item.poster_path}
                          title={item.title}
                          mediaType={item.media_type}
                          size="w185"
                          className="w-full h-full group-hover:scale-105 transition-transform duration-200"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-display font-bold text-sm text-[#f6f2e8] line-clamp-2 group-hover:text-[#ffd13b] transition-colors">
                          {item.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 font-mono-num text-[11px]">
                          <span
                            className="ink-sharp px-1.5 py-0.5 rounded border border-[#0c0f0e] text-[10px] font-bold"
                            style={{
                              backgroundColor: isTv
                                ? 'var(--accent-aqua)'
                                : 'var(--accent-tangerine)',
                              color: '#0c0f0e',
                            }}
                          >
                            {isTv ? 'TV Series' : 'Movie'}
                          </span>
                          <span className="text-[#cdd8d1]">
                            {formatReleaseYear(item.release_date)}
                          </span>
                          {item.vote_average > 0 && (
                            <span className="text-[#ffd13b] font-bold">
                              {item.vote_average.toFixed(1)}
                            </span>
                          )}
                        </div>
                        {item.overview && (
                          <p className="text-[11px] text-[#9fb1aa] line-clamp-2">
                            {toTitleCase(item.overview)}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* ============================================================
          SELECTED ACTOR / DIRECTOR FILMOGRAPHY
          ============================================================ */}
      {selectedPerson && (
        <PersonFilmographyView
          key={selectedPerson.id}
          person={selectedPerson}
          credits={personCredits}
          loading={personLoading}
          error={personError}
          onAddMediaToPlaylist={onAddMediaToPlaylist}
          onSuggestFromTitle={(media) => void handleSelectTitle(media)}
          onNewSearch={() => {
            setSelectedPerson(null);
            setPersonCredits([]);
            handleClearSearch();
          }}
        />
      )}

      {/* ============================================================
          UPGRADED STARTING TITLE STAGE — exact /cinema-bg.jpg collage
          ============================================================ */}
      {!selectedTitle &&
        !selectedPerson &&
        !showSearchGrid &&
        !(showDropdown && query.trim().length >= 2) && (
          <section className="starting-title-stage-bg relative z-10 rounded-[32px] border-2 border-[#20e6d2]/55 px-6 sm:px-10 py-14 sm:py-16 flex flex-col items-center justify-center text-center gap-5">
          <div className="relative z-10 flex items-center justify-center gap-3.5">
            <div
              className="w-16 h-20 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center -rotate-6"
              style={{
                backgroundColor: 'var(--accent-lime)',
                color: '#0c0f0e',
                boxShadow:
                  '0 5px 0 0 var(--accent-lime-rim), 0 0 28px -4px var(--accent-lime-glow)',
              }}
            >
              <Film size={28} strokeWidth={2.6} />
            </div>
            <div
              className="w-16 h-20 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center rotate-6"
              style={{
                backgroundColor: 'var(--accent-aqua)',
                color: '#0c0f0e',
                boxShadow:
                  '0 5px 0 0 var(--accent-aqua-rim), 0 0 28px -4px var(--accent-aqua-glow)',
              }}
            >
              <Tv size={28} strokeWidth={2.6} />
            </div>
          </div>

          <h3 className="relative z-10 font-display font-black text-2xl sm:text-3xl text-[#f6f2e8] headline-extrude">
            Pick A Starting Title Above
          </h3>
        </section>
      )}

      {/* ============================================================
          SELECTED SEED TITLE + HYBRID RECOMMENDATIONS
          ============================================================ */}
      {selectedTitle && (
        <div ref={recSectionRef} className="space-y-8 scroll-mt-24">
          {/* Selected Title Hero Card */}
          <motion.section
            key={`${selectedTitle.media_type}-${selectedTitle.id}`}
            initial={{ opacity: 0, y: 18, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 26 }}
            className="relative rounded-[32px] border-2 overflow-hidden p-6 sm:p-8"
            style={{
              borderColor: seedAccent,
              backgroundColor: '#0e1615',
              boxShadow: `0 1px 0 rgba(255,255,255,0.12) inset, 0 26px 56px -16px rgba(0,0,0,0.88), 0 6px 0 0 #090c0b, 0 0 42px -14px ${seedGlow}`,
            }}
          >
            {seedBackdrop && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-28"
                style={{
                  backgroundImage: `url(${seedBackdrop})`,
                  filter: 'blur(3px) saturate(1.1)',
                }}
              />
            )}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background: isSeedTv
                  ? 'linear-gradient(105deg, rgba(8,18,20,0.94) 0%, rgba(10,20,22,0.82) 55%, rgba(8,18,20,0.92) 100%)'
                  : 'linear-gradient(105deg, rgba(14,18,12,0.94) 0%, rgba(18,22,14,0.82) 55%, rgba(12,16,12,0.92) 100%)',
              }}
            />

            <div className="relative z-10 flex flex-col md:flex-row gap-6 sm:gap-8 items-start">
              <div
                className="shrink-0 w-32 sm:w-40 aspect-[2/3] rounded-2xl overflow-hidden border-[3px]"
                style={{
                  borderColor: seedAccent,
                  boxShadow: `0 18px 36px rgba(0,0,0,0.72), 0 0 26px -6px ${seedGlow}`,
                }}
              >
                <PosterArtwork
                  posterPath={selectedTitle.poster_path}
                  title={selectedTitle.title}
                  mediaType={selectedTitle.media_type}
                  size="w342"
                  className="w-full h-full"
                />
              </div>

              <div className="flex-1 min-w-0 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="ink-sharp font-mono-num text-[10px] font-bold px-2.5 py-1 rounded-lg border-2 border-[#0c0f0e]"
                    style={{ backgroundColor: seedAccent, color: '#0c0f0e' }}
                  >
                    {isSeedTv ? 'Selected TV Series' : 'Selected Movie'}
                  </span>
                  <span className="font-mono-num text-xs font-bold text-[#e2eae5]">
                    {formatReleaseYear(selectedTitle.release_date)}
                  </span>
                  {selectedTitle.vote_average > 0 && (
                    <span className="inline-flex items-center gap-1 font-mono-num text-xs font-bold text-[#ffd13b]">
                      <Star size={13} fill="#ffd13b" stroke="#0c0f0e" strokeWidth={1.6} />
                      {selectedTitle.vote_average.toFixed(1)}
                    </span>
                  )}
                  {selectedMeta?.runtime && (
                    <span className="inline-flex items-center gap-1 font-mono-num text-xs text-[#cdd8d1]">
                      <Clock size={12} />
                      {selectedMeta.runtime} Min
                    </span>
                  )}
                  {selectedMeta?.number_of_seasons && (
                    <span className="font-mono-num text-xs text-[#cdd8d1]">
                      {selectedMeta.number_of_seasons}{' '}
                      {selectedMeta.number_of_seasons === 1 ? 'Season' : 'Seasons'}
                    </span>
                  )}
                </div>

                <div>
                  <p
                    className="font-mono-num text-[11px] font-bold tracking-[0.12em]"
                    style={{ color: isSeedTv ? '#20e6d2' : '#c8ff2e' }}
                  >
                    Because You Selected
                  </p>
                  <h2 className="mt-1 font-display font-black text-2xl sm:text-4xl text-[#f6f2e8] leading-tight headline-extrude">
                    {selectedTitle.title}
                  </h2>
                </div>

                {(selectedMeta?.genres?.length || selectedTitle.genre_ids?.length) > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(selectedMeta?.genres
                      ? selectedMeta.genres.map((g) => g.name)
                      : selectedTitle.genre_ids.map((id) => GENRE_MAP[id]).filter(Boolean)
                    )
                      .slice(0, 5)
                      .map((genre) => (
                        <span
                          key={genre}
                          className="font-mono-num text-[10px] font-bold px-2.5 py-1 rounded-lg border border-[#4a625c] bg-[#0b1211]/85 text-[#dce6e0]"
                        >
                          {genre}
                        </span>
                      ))}
                  </div>
                )}

                {selectedMeta?.keywords?.length ? (
                  <p className="font-mono-num text-[11px] text-[#cdd8d1]">
                    Themes:{' '}
                    <span className="text-[#ffd13b]">
                      {selectedMeta.keywords
                        .slice(0, 5)
                        .map((k) => toTitleCase(k.name))
                        .join(' · ')}
                    </span>
                  </p>
                ) : null}

                {selectedTitle.overview && (
                  <p className="text-sm leading-relaxed text-[#dbe3de] max-w-3xl line-clamp-3">
                    {toTitleCase(selectedTitle.overview)}
                  </p>
                )}

                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onAddMediaToPlaylist(selectedTitle)}
                    className={`btn-3d px-4 py-2.5 text-[11px] tracking-wider ${
                      isSeedTv ? 'btn-3d-aqua' : 'btn-3d-lime'
                    }`}
                  >
                    <Plus size={14} strokeWidth={3} />
                    Watchlist
                  </button>
                  <button
                    type="button"
                    disabled={recLoading}
                    onClick={() => void runEngine(selectedTitle, selectedMeta, true)}
                    className="btn-3d btn-3d-surface px-4 py-2.5 text-[11px] tracking-wider"
                  >
                    <RefreshCw
                      size={14}
                      strokeWidth={2.5}
                      className={recLoading ? 'animate-spin' : ''}
                    />
                    Refresh Recommendations
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTitle(null);
                      setEngineOutput(null);
                      handleClearSearch();
                    }}
                    className="btn-3d btn-3d-surface px-4 py-2.5 text-[11px] tracking-wider"
                  >
                    <Search size={14} strokeWidth={2.5} />
                    New Search
                  </button>
                </div>
              </div>
            </div>
          </motion.section>

          {/* Hybrid Recommendations Deck */}
          <section
            className={`${isSeedTv ? 'window-series-bg border-[#20e6d2]/55' : 'window-movies-bg border-[#c8ff2e]/55'} rounded-[32px] border-2 p-5 sm:p-8 space-y-6`}
          >
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <p
                  className="font-mono-num text-[11px] font-bold tracking-[0.1em]"
                  style={{ color: isSeedTv ? '#20e6d2' : '#c8ff2e' }}
                >
                  {engineOutput && engineOutput.tasteProfile.watchedCount > 0
                    ? `Hybrid Ranking · ${engineOutput.candidatePoolSize} Candidates Analyzed · ${engineOutput.tasteProfile.watchedCount} Watched Titles Factored`
                    : engineOutput
                      ? `Ranked From ${engineOutput.candidatePoolSize} TMDB Candidates`
                      : 'Hybrid Recommendation Engine'}
                </p>
                <h3 className="font-display font-black text-2xl sm:text-3xl text-[#f6f2e8] headline-extrude">
                  Recommended For You ({visibleRecommendations.length})
                </h3>
                {engineOutput && engineOutput.bridgeTitlesUsed.length > 0 && (
                  <p className="font-mono-num text-[11px] text-[#ffd13b]">
                    Bridging With Your Watched Titles:{' '}
                    {engineOutput.bridgeTitlesUsed.join(' & ')}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Media Type Filter */}
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'movie', label: 'Movies' },
                      { id: 'tv', label: 'Series' },
                    ] as const
                  ).map((f) => {
                    const active = resultMediaFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setResultMediaFilter(f.id)}
                        className={`btn-3d px-3 py-1.5 text-[10px] tracking-wider ${
                          active
                            ? f.id === 'tv'
                              ? 'btn-3d-aqua'
                              : 'btn-3d-lime'
                            : 'btn-3d-surface'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                {/* Exclude Playlist selector */}
                <div className="relative flex items-center w-full sm:w-auto">
                  <Filter
                    size={13}
                    className="pointer-events-none absolute left-3 text-[#ffd13b]"
                  />
                  <select
                    value={excludePlaylistId}
                    onChange={(e) => setExcludePlaylistId(e.target.value)}
                    aria-label="Exclude titles saved in watchlist"
                    className="input-3d !py-2 !pl-8 !pr-8 !text-[11px] font-mono-num w-full sm:w-auto sm:min-w-[210px] appearance-none cursor-pointer [color-scheme:dark]"
                  >
                    <option value="none">Exclude Watchlist: None</option>
                    {playlists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        Hide In: {pl.name} ({pl.items.length})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={14}
                    className="pointer-events-none absolute right-2.5 text-[#cdd8d1]"
                  />
                </div>
              </div>
            </div>

            {recLoading && <SuggestionSkeletonGrid stage={recStage} />}

            {!recLoading && recError && (
              <div
                role="alert"
                className="rounded-2xl border-2 border-[#e63946] bg-[#e63946]/15 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <p className="font-display font-bold text-base text-[#f6f2e8]">
                    Could Not Generate Recommendations
                  </p>
                  <p className="mt-1 text-sm text-[#dbe3de]">{recError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void runEngine(selectedTitle, selectedMeta, true)}
                  className="btn-3d btn-3d-lime px-4 py-2.5 text-xs shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            {!recLoading && !recError && visibleRecommendations.length === 0 && (
              <div className="rounded-2xl border-2 border-dashed border-[var(--border-strong)] bg-[#0b1211]/85 p-10 text-center space-y-3">
                <p className="font-display font-bold text-lg text-[#f6f2e8]">
                  No Unwatched Recommendations Match This Filter
                </p>
                <p className="text-sm text-[#cdd8d1] max-w-md mx-auto">
                  Reset The Media Type Or Excluded Watchlist Filters, Or Try Another Starting Title.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setResultMediaFilter('all');
                      setExcludePlaylistId('none');
                    }}
                    className="btn-3d btn-3d-surface px-4 py-2 text-xs"
                  >
                    Reset Filters
                  </button>
                </div>
              </div>
            )}

            {!recLoading && !recError && visibleRecommendations.length > 0 && (
              <motion.div
                layout
                className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              >
                {visibleRecommendations.map((rec, idx) => {
                  const { item, score, badge, reasons } = rec;
                  const isTv = item.media_type === 'tv';
                  const badgeStyle = BADGE_META[badge];

                  return (
                    <motion.article
                      key={`${item.media_type}-${item.id}`}
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.24,
                        delay: Math.min(idx * 0.03, 0.35),
                      }}
                      className="group rounded-[22px] border-2 p-3 flex flex-col gap-3 transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-1.5"
                      style={{
                        backgroundColor: 'rgba(11, 18, 17, 0.94)',
                        borderColor: 'var(--border-strong)',
                        boxShadow:
                          '0 12px 26px -12px rgba(0,0,0,0.85), 3px 4px 0 0 #070a09',
                      }}
                    >
                      {/* Poster with Match Score + Media badge + always-accessible + Playlist */}
                      <div className="relative aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#0c0f0e]">
                        <PosterArtwork
                          posterPath={item.poster_path}
                          title={item.title}
                          mediaType={item.media_type}
                          size="w342"
                          className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                        />

                        <div className="pointer-events-none absolute top-2 left-2 right-2 flex items-center justify-between gap-1.5">
                          <span
                            className="ink-sharp font-mono-num text-[9px] font-bold px-2 py-0.5 rounded-md border border-[#0c0f0e]"
                            style={{
                              backgroundColor: badgeStyle.bg,
                              color: '#0c0f0e',
                              boxShadow: `0 2px 0 0 #0c0f0e, 0 0 10px -2px ${badgeStyle.glow}`,
                            }}
                          >
                            {score}% Match
                          </span>
                          {item.vote_average > 0 && (
                            <span
                              className="ink-sharp font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#0c0f0e]"
                              style={{
                                backgroundColor: 'var(--accent-gold)',
                                color: '#0c0f0e',
                                boxShadow: '0 2px 0 0 #0c0f0e',
                              }}
                            >
                              {item.vote_average.toFixed(1)}
                            </span>
                          )}
                        </div>

                        <div className="absolute bottom-2 left-2 right-2 z-20 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAddMediaToPlaylist(item)}
                            className={`btn-3d flex-1 py-2 px-2.5 text-[10px] tracking-wider ${
                              isTv ? 'btn-3d-aqua' : 'btn-3d-lime'
                            }`}
                            aria-label={`Add ${item.title} to a watchlist`}
                          >
                            <Plus size={13} strokeWidth={3} />
                            Watchlist
                          </button>
                        </div>
                      </div>

                      {/* Title + metadata */}
                      <div className="flex-1 flex flex-col gap-2 px-0.5">
                        <div className="flex items-center justify-between gap-2 font-mono-num text-[10px]">
                          <span
                            className="font-bold"
                            style={{ color: isTv ? '#20e6d2' : '#c8ff2e' }}
                          >
                            {isTv ? 'TV Series' : 'Movie'} · {formatReleaseYear(item.release_date)}
                          </span>
                          <span className="text-[#ffd13b] font-bold">
                            {badgeStyle.label}
                          </span>
                        </div>

                        <h4 className="font-display font-bold text-sm leading-snug text-[#f6f2e8] line-clamp-2 group-hover:text-[#ffd13b] transition-colors">
                          {item.title}
                        </h4>

                        {/* Grounded metadata-based explanations */}
                        <div className="rounded-xl border border-[#2f4540] bg-[#0e1716]/90 p-2.5 space-y-1.5 flex-1">
                          {reasons.map((reason, rIdx) => (
                            <p
                              key={rIdx}
                              className="text-[11px] leading-snug text-[#d4e0da] flex items-start gap-1.5"
                            >
                              <span
                                aria-hidden="true"
                                className="mt-1.5 shrink-0 w-1.5 h-1.5 rounded-full"
                                style={{
                                  backgroundColor:
                                    rIdx === 0 ? badgeStyle.bg : 'var(--accent-gold)',
                                }}
                              />
                              <span>{toTitleCase(reason)}</span>
                            </p>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleOpenDetails(rec)}
                        className="btn-3d btn-3d-surface w-full py-2 text-[10px] tracking-wider"
                      >
                        View More
                      </button>
                    </motion.article>
                  );
                })}
              </motion.div>
            )}
          </section>
        </div>
      )}

      {/* ============================================================
          VIEW MORE DETAIL MODAL
          ============================================================ */}
      <AnimatePresence>
        {detailModalRec && (
          <div
            className="fixed inset-0 z-[125] flex items-center justify-center p-4 no-print"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rec-detail-title"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDetailModalRec(null)}
              className="absolute inset-0 bg-black/78"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              className="panel-3d-elevated relative w-full max-w-2xl rounded-[30px] overflow-hidden p-6 sm:p-7 max-h-[88vh] overflow-y-auto clean-scroll"
            >
              <button
                type="button"
                onClick={() => setDetailModalRec(null)}
                aria-label="Close details modal"
                className="btn-3d btn-3d-surface w-9 h-9 !p-0 absolute top-4 right-4 z-10"
              >
                <X size={17} />
              </button>

              <div className="flex flex-col sm:flex-row gap-6">
                <div className="shrink-0 w-36 sm:w-44 aspect-[2/3] rounded-2xl overflow-hidden border-2 border-[#0c0f0e] shadow-[0_14px_30px_rgba(0,0,0,0.6)]">
                  <PosterArtwork
                    posterPath={detailModalRec.item.poster_path}
                    title={detailModalRec.item.title}
                    mediaType={detailModalRec.item.media_type}
                    size="w342"
                    className="w-full h-full"
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-3 pr-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="ink-sharp font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#0c0f0e]"
                      style={{
                        backgroundColor: BADGE_META[detailModalRec.badge].bg,
                        color: '#0c0f0e',
                      }}
                    >
                      {detailModalRec.score}% · {BADGE_META[detailModalRec.badge].label}
                    </span>
                    <span className="font-mono-num text-xs text-[#cdd8d1]">
                      {formatReleaseDate(detailModalRec.item.release_date)}
                    </span>
                    {detailModalRec.item.vote_average > 0 && (
                      <span className="font-mono-num text-xs font-bold text-[#ffd13b]">
                        TMDB {detailModalRec.item.vote_average.toFixed(1)} (
                        {detailModalRec.item.vote_count.toLocaleString()} Votes)
                      </span>
                    )}
                  </div>

                  <h3
                    id="rec-detail-title"
                    className="font-display font-black text-2xl text-[#f6f2e8] leading-snug"
                  >
                    {detailModalRec.item.title}
                  </h3>

                  {detailLoading && (
                    <p className="font-mono-num text-[11px] text-[#98aba2]">
                      Loading Full TMDB Details...
                    </p>
                  )}

                  {detailModalMeta && (
                    <div className="space-y-2 font-mono-num text-[11px] text-[#cdd8d1]">
                      <div className="flex flex-wrap items-center gap-3">
                        {detailModalMeta.runtime && (
                          <span>Runtime: {detailModalMeta.runtime} Min</span>
                        )}
                        {detailModalMeta.number_of_seasons && (
                          <span>
                            {detailModalMeta.number_of_seasons}{' '}
                            {detailModalMeta.number_of_seasons === 1
                              ? 'Season'
                              : 'Seasons'}
                          </span>
                        )}
                        {detailModalMeta.number_of_episodes && (
                          <span>{detailModalMeta.number_of_episodes} Episodes</span>
                        )}
                      </div>
                      {detailModalMeta.directors.length > 0 && (
                        <p>
                          <span className="text-[#98aba2]">
                            {detailModalRec.item.media_type === 'tv'
                              ? 'Created By: '
                              : 'Directed By: '}
                          </span>
                          <span className="text-[#f6f2e8]">
                            {detailModalMeta.directors.map((d) => toTitleCase(d.name)).join(', ')}
                          </span>
                        </p>
                      )}
                      {detailModalMeta.cast.length > 0 && (
                        <p>
                          <span className="text-[#98aba2]">Cast: </span>
                          <span className="text-[#e2eae5]">
                            {detailModalMeta.cast
                              .slice(0, 5)
                              .map((c) => toTitleCase(c.name))
                              .join(', ')}
                          </span>
                        </p>
                      )}
                    </div>
                  )}

                  <div className="rounded-xl border border-[#354b46] bg-[#0b1211]/88 p-3 space-y-1.5">
                    <p className="font-mono-num text-[11px] font-bold tracking-wide text-[#ffd13b]">
                      Why We Recommended This
                    </p>
                    {detailModalRec.reasons.map((r, i) => (
                      <p key={i} className="text-xs text-[#dce6e0]">
                        • {toTitleCase(r)}
                      </p>
                    ))}
                  </div>

                  <p className="text-sm leading-relaxed text-[#dbe3de]">
                    {detailModalRec.item.overview
                      ? toTitleCase(detailModalRec.item.overview)
                      : 'No Overview Available From TMDB.'}
                  </p>

                  <div className="pt-2 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        onAddMediaToPlaylist(detailModalRec.item);
                        setDetailModalRec(null);
                      }}
                      className={`btn-3d px-4 py-2.5 text-xs tracking-wider ${
                        detailModalRec.item.media_type === 'tv'
                          ? 'btn-3d-aqua'
                          : 'btn-3d-lime'
                      }`}
                    >
                      <Plus size={15} strokeWidth={3} />
                      Add To Watchlist
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailModalRec.item;
                        setDetailModalRec(null);
                        void handleSelectTitle(target);
                      }}
                      className="btn-3d btn-3d-tangerine px-4 py-2.5 text-xs tracking-wider"
                    >
                      <Search size={14} strokeWidth={2.6} />
                      Suggest From This
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
