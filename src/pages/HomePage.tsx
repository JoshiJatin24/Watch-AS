import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { CINEMA_QUOTES } from '../lib/quotes';
import {
  fetchTopMoviesPage,
  fetchTopTvSeriesPage,
  fetchUpcomingMoviesPage,
  fetchUpcomingTvSeriesPage,
  getTmdbConfigMessage,
  isTmdbConfigured,
  mergeUniqueById,
  mergeUniqueSortedByRating,
} from '../lib/tmdb';
import type { TmdbMediaItem } from '../types';
import { MediaPosterCard } from '../components/MediaPosterCard';
import { MediaDetailModal } from '../components/MediaDetailModal';
import { CinemaLoader, PosterSkeletonRow } from '../components/CinemaLoader';
import { FaqSection } from '../components/FaqSection';
import { usePreferences } from '../context/PreferencesContext';

interface HomePageProps {
  onAddMediaToPlaylist: (media: TmdbMediaItem) => void;
}

const INITIAL_PAGES = 2; // Load 40 initial movies and 40 initial series

export const HomePage: React.FC<HomePageProps> = ({ onAddMediaToPlaylist }) => {
  const { recordLastUpdated } = usePreferences();

  const [quoteIdx, setQuoteIdx] = useState(0);
  const currentQuote = CINEMA_QUOTES[quoteIdx];

  // Top Movies state
  const [movies, setMovies] = useState<TmdbMediaItem[]>([]);
  const [moviesLoading, setMoviesLoading] = useState<boolean>(isTmdbConfigured);
  const [moviesLoadingMore, setMoviesLoadingMore] = useState<boolean>(false);
  const [moviesError, setMoviesError] = useState<string | null>(
    isTmdbConfigured ? null : getTmdbConfigMessage()
  );
  const [moviesMoreError, setMoviesMoreError] = useState<string | null>(null);
  const [moviesPage, setMoviesPage] = useState<number>(0);
  const [moviesTotalPages, setMoviesTotalPages] = useState<number>(1);
  const fetchedMoviePagesRef = useRef<Set<number>>(new Set());
  const loadingMoreMoviesRef = useRef<boolean>(false);

  // Top Series state
  const [series, setSeries] = useState<TmdbMediaItem[]>([]);
  const [seriesLoading, setSeriesLoading] = useState<boolean>(isTmdbConfigured);
  const [seriesLoadingMore, setSeriesLoadingMore] = useState<boolean>(false);
  const [seriesError, setSeriesError] = useState<string | null>(
    isTmdbConfigured ? null : getTmdbConfigMessage()
  );
  const [seriesMoreError, setSeriesMoreError] = useState<string | null>(null);
  const [seriesPage, setSeriesPage] = useState<number>(0);
  const [seriesTotalPages, setSeriesTotalPages] = useState<number>(1);
  const fetchedSeriesPagesRef = useRef<Set<number>>(new Set());
  const loadingMoreSeriesRef = useRef<boolean>(false);

  // Upcoming Movies state
  const [upcomingMovies, setUpcomingMovies] = useState<TmdbMediaItem[]>([]);
  const [upcomingLoading, setUpcomingLoading] = useState<boolean>(isTmdbConfigured);
  const [upcomingLoadingMore, setUpcomingLoadingMore] = useState<boolean>(false);
  const [upcomingError, setUpcomingError] = useState<string | null>(
    isTmdbConfigured ? null : getTmdbConfigMessage()
  );
  const [upcomingMoreError, setUpcomingMoreError] = useState<string | null>(null);
  const [upcomingPage, setUpcomingPage] = useState<number>(0);
  const [upcomingTotalPages, setUpcomingTotalPages] = useState<number>(1);
  const fetchedUpcomingPagesRef = useRef<Set<number>>(new Set());
  const loadingMoreUpcomingRef = useRef<boolean>(false);

  // Upcoming Series state
  const [upcomingSeries, setUpcomingSeries] = useState<TmdbMediaItem[]>([]);
  const [upcomingSeriesLoading, setUpcomingSeriesLoading] = useState<boolean>(isTmdbConfigured);
  const [upcomingSeriesLoadingMore, setUpcomingSeriesLoadingMore] = useState<boolean>(false);
  const [upcomingSeriesError, setUpcomingSeriesError] = useState<string | null>(
    isTmdbConfigured ? null : getTmdbConfigMessage()
  );
  const [upcomingSeriesMoreError, setUpcomingSeriesMoreError] = useState<string | null>(null);
  const [upcomingSeriesPage, setUpcomingSeriesPage] = useState<number>(0);
  const [upcomingSeriesTotalPages, setUpcomingSeriesTotalPages] = useState<number>(1);
  const fetchedUpcomingSeriesPagesRef = useRef<Set<number>>(new Set());
  const loadingMoreUpcomingSeriesRef = useRef<boolean>(false);

  // Modal for View More Details (Trailer & Teaser enabled ONLY for Upcoming Movies & Series)
  const [detailModalState, setDetailModalState] = useState<{
    media: TmdbMediaItem;
    isUpcoming: boolean;
  } | null>(null);

  const movieRailRef = useRef<HTMLDivElement>(null);
  const tvRailRef = useRef<HTMLDivElement>(null);
  const upcomingRailRef = useRef<HTMLDivElement>(null);
  const upcomingSeriesRailRef = useRef<HTMLDivElement>(null);
  const movieSentinelRef = useRef<HTMLDivElement>(null);
  const tvSentinelRef = useRef<HTMLDivElement>(null);
  const upcomingSentinelRef = useRef<HTMLDivElement>(null);
  const upcomingSeriesSentinelRef = useRef<HTMLDivElement>(null);

  const loadInitialMovies = useCallback(
    async (signal?: AbortSignal) => {
      if (!isTmdbConfigured) {
        setMoviesLoading(false);
        setMoviesError(getTmdbConfigMessage());
        return;
      }
      setMoviesLoading(true);
      setMoviesError(null);
      setMoviesMoreError(null);
      fetchedMoviePagesRef.current.clear();

      try {
        const pageNumbers = Array.from({ length: INITIAL_PAGES }, (_, i) => i + 1);
        const settled = await Promise.allSettled(
          pageNumbers.map((p) => fetchTopMoviesPage(p, signal))
        );
        if (signal?.aborted) return;

        let merged: TmdbMediaItem[] = [];
        let maxPage = 0;
        let totalPages = 1;
        let firstError: unknown = null;

        for (const entry of settled) {
          if (entry.status === 'fulfilled') {
            const r = entry.value;
            fetchedMoviePagesRef.current.add(r.page);
            merged = mergeUniqueSortedByRating(merged, r.items);
            if (r.page > maxPage) maxPage = r.page;
            if (r.totalPages > totalPages) totalPages = r.totalPages;
          } else if (!firstError) {
            firstError = entry.reason;
          }
        }

        if (merged.length === 0 && firstError) {
          throw firstError;
        }

        setMovies(merged);
        setMoviesPage(Math.max(1, maxPage));
        setMoviesTotalPages(totalPages);
        setMoviesLoading(false);
        recordLastUpdated();
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setMoviesError(err instanceof Error ? err.message : 'Unable To Load Top Movies.');
          setMoviesLoading(false);
        }
      }
    },
    [recordLastUpdated]
  );

  const loadInitialSeries = useCallback(
    async (signal?: AbortSignal) => {
      if (!isTmdbConfigured) {
        setSeriesLoading(false);
        setSeriesError(getTmdbConfigMessage());
        return;
      }
      setSeriesLoading(true);
      setSeriesError(null);
      setSeriesMoreError(null);
      fetchedSeriesPagesRef.current.clear();

      try {
        const pageNumbers = Array.from({ length: INITIAL_PAGES }, (_, i) => i + 1);
        const settled = await Promise.allSettled(
          pageNumbers.map((p) => fetchTopTvSeriesPage(p, signal))
        );
        if (signal?.aborted) return;

        let merged: TmdbMediaItem[] = [];
        let maxPage = 0;
        let totalPages = 1;
        let firstError: unknown = null;

        for (const entry of settled) {
          if (entry.status === 'fulfilled') {
            const r = entry.value;
            fetchedSeriesPagesRef.current.add(r.page);
            merged = mergeUniqueSortedByRating(merged, r.items);
            if (r.page > maxPage) maxPage = r.page;
            if (r.totalPages > totalPages) totalPages = r.totalPages;
          } else if (!firstError) {
            firstError = entry.reason;
          }
        }

        if (merged.length === 0 && firstError) {
          throw firstError;
        }

        setSeries(merged);
        setSeriesPage(Math.max(1, maxPage));
        setSeriesTotalPages(totalPages);
        setSeriesLoading(false);
        recordLastUpdated();
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSeriesError(err instanceof Error ? err.message : 'Unable To Load Top Series.');
          setSeriesLoading(false);
        }
      }
    },
    [recordLastUpdated]
  );

  const loadInitialUpcoming = useCallback(
    async (signal?: AbortSignal) => {
      if (!isTmdbConfigured) {
        setUpcomingLoading(false);
        setUpcomingError(getTmdbConfigMessage());
        return;
      }
      setUpcomingLoading(true);
      setUpcomingError(null);
      setUpcomingMoreError(null);
      fetchedUpcomingPagesRef.current.clear();

      try {
        const res = await fetchUpcomingMoviesPage(1, signal);
        if (signal?.aborted) return;
        fetchedUpcomingPagesRef.current.add(res.page);
        setUpcomingMovies(res.items);
        setUpcomingPage(res.page);
        setUpcomingTotalPages(res.totalPages);
        setUpcomingLoading(false);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setUpcomingError(
            err instanceof Error ? err.message : 'Unable To Load Upcoming Movies.'
          );
          setUpcomingLoading(false);
        }
      }
    },
    []
  );

  const loadInitialUpcomingSeries = useCallback(async (signal?: AbortSignal) => {
    if (!isTmdbConfigured) {
      setUpcomingSeriesLoading(false);
      setUpcomingSeriesError(getTmdbConfigMessage());
      return;
    }
    setUpcomingSeriesLoading(true);
    setUpcomingSeriesError(null);
    setUpcomingSeriesMoreError(null);
    fetchedUpcomingSeriesPagesRef.current.clear();

    try {
      const res = await fetchUpcomingTvSeriesPage(1, signal);
      if (signal?.aborted) return;
      fetchedUpcomingSeriesPagesRef.current.add(res.page);
      setUpcomingSeries(res.items);
      setUpcomingSeriesPage(res.page);
      setUpcomingSeriesTotalPages(res.totalPages);
      setUpcomingSeriesLoading(false);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setUpcomingSeriesError(
          err instanceof Error ? err.message : 'Unable To Load Upcoming Series.'
        );
        setUpcomingSeriesLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // Load in two balanced parallel pairs so Home paints fast without overwhelming cold TLS
    void (async () => {
      await Promise.allSettled([
        loadInitialMovies(controller.signal),
        loadInitialSeries(controller.signal),
      ]);
      if (!controller.signal.aborted) {
        await Promise.allSettled([
          loadInitialUpcoming(controller.signal),
          loadInitialUpcomingSeries(controller.signal),
        ]);
      }
    })();
    return () => controller.abort();
  }, [loadInitialMovies, loadInitialSeries, loadInitialUpcoming, loadInitialUpcomingSeries]);

  const loadMoreMovies = useCallback(async () => {
    const nextPage = moviesPage + 1;
    if (
      loadingMoreMoviesRef.current ||
      moviesLoading ||
      nextPage > moviesTotalPages ||
      fetchedMoviePagesRef.current.has(nextPage)
    ) {
      return;
    }

    loadingMoreMoviesRef.current = true;
    setMoviesLoadingMore(true);
    setMoviesMoreError(null);

    try {
      const res = await fetchTopMoviesPage(nextPage);
      fetchedMoviePagesRef.current.add(res.page);
      setMovies((prev) => mergeUniqueSortedByRating(prev, res.items));
      setMoviesPage(res.page);
      setMoviesTotalPages(res.totalPages);
      recordLastUpdated();
    } catch (err) {
      setMoviesMoreError(
        err instanceof Error ? err.message : 'Could Not Load More Movies.'
      );
    } finally {
      loadingMoreMoviesRef.current = false;
      setMoviesLoadingMore(false);
    }
  }, [moviesPage, moviesTotalPages, moviesLoading, recordLastUpdated]);

  const loadMoreSeries = useCallback(async () => {
    const nextPage = seriesPage + 1;
    if (
      loadingMoreSeriesRef.current ||
      seriesLoading ||
      nextPage > seriesTotalPages ||
      fetchedSeriesPagesRef.current.has(nextPage)
    ) {
      return;
    }

    loadingMoreSeriesRef.current = true;
    setSeriesLoadingMore(true);
    setSeriesMoreError(null);

    try {
      const res = await fetchTopTvSeriesPage(nextPage);
      fetchedSeriesPagesRef.current.add(res.page);
      setSeries((prev) => mergeUniqueSortedByRating(prev, res.items));
      setSeriesPage(res.page);
      setSeriesTotalPages(res.totalPages);
      recordLastUpdated();
    } catch (err) {
      setSeriesMoreError(
        err instanceof Error ? err.message : 'Could Not Load More Series.'
      );
    } finally {
      loadingMoreSeriesRef.current = false;
      setSeriesLoadingMore(false);
    }
  }, [seriesPage, seriesTotalPages, seriesLoading, recordLastUpdated]);

  const loadMoreUpcoming = useCallback(async () => {
    const nextPage = upcomingPage + 1;
    if (
      loadingMoreUpcomingRef.current ||
      upcomingLoading ||
      nextPage > upcomingTotalPages ||
      fetchedUpcomingPagesRef.current.has(nextPage)
    ) {
      return;
    }

    loadingMoreUpcomingRef.current = true;
    setUpcomingLoadingMore(true);
    setUpcomingMoreError(null);

    try {
      const res = await fetchUpcomingMoviesPage(nextPage);
      fetchedUpcomingPagesRef.current.add(res.page);
      setUpcomingMovies((prev) => mergeUniqueById(prev, res.items));
      setUpcomingPage(res.page);
      setUpcomingTotalPages(res.totalPages);
    } catch (err) {
      setUpcomingMoreError(
        err instanceof Error ? err.message : 'Could Not Load More Upcoming Movies.'
      );
    } finally {
      loadingMoreUpcomingRef.current = false;
      setUpcomingLoadingMore(false);
    }
  }, [upcomingPage, upcomingTotalPages, upcomingLoading]);

  const loadMoreUpcomingSeries = useCallback(async () => {
    const nextPage = upcomingSeriesPage + 1;
    if (
      loadingMoreUpcomingSeriesRef.current ||
      upcomingSeriesLoading ||
      nextPage > upcomingSeriesTotalPages ||
      fetchedUpcomingSeriesPagesRef.current.has(nextPage)
    ) {
      return;
    }

    loadingMoreUpcomingSeriesRef.current = true;
    setUpcomingSeriesLoadingMore(true);
    setUpcomingSeriesMoreError(null);

    try {
      const res = await fetchUpcomingTvSeriesPage(nextPage);
      fetchedUpcomingSeriesPagesRef.current.add(res.page);
      setUpcomingSeries((prev) => mergeUniqueById(prev, res.items));
      setUpcomingSeriesPage(res.page);
      setUpcomingSeriesTotalPages(res.totalPages);
    } catch (err) {
      setUpcomingSeriesMoreError(
        err instanceof Error ? err.message : 'Could Not Load More Upcoming Series.'
      );
    } finally {
      loadingMoreUpcomingSeriesRef.current = false;
      setUpcomingSeriesLoadingMore(false);
    }
  }, [upcomingSeriesPage, upcomingSeriesTotalPages, upcomingSeriesLoading]);

  // Progressive horizontal infinite scroll for Top Movies
  useEffect(() => {
    const root = movieRailRef.current;
    const target = movieSentinelRef.current;
    if (!root || !target || moviesLoading || moviesPage >= moviesTotalPages) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreMovies();
        }
      },
      { root, rootMargin: '0px 420px 0px 0px', threshold: 0.1 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [moviesLoading, moviesPage, moviesTotalPages, loadMoreMovies]);

  // Progressive horizontal infinite scroll for Top Series
  useEffect(() => {
    const root = tvRailRef.current;
    const target = tvSentinelRef.current;
    if (!root || !target || seriesLoading || seriesPage >= seriesTotalPages) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreSeries();
        }
      },
      { root, rootMargin: '0px 420px 0px 0px', threshold: 0.1 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [seriesLoading, seriesPage, seriesTotalPages, loadMoreSeries]);

  // Progressive horizontal infinite scroll for Upcoming Movies
  useEffect(() => {
    const root = upcomingRailRef.current;
    const target = upcomingSentinelRef.current;
    if (!root || !target || upcomingLoading || upcomingPage >= upcomingTotalPages) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreUpcoming();
        }
      },
      { root, rootMargin: '0px 420px 0px 0px', threshold: 0.1 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [upcomingLoading, upcomingPage, upcomingTotalPages, loadMoreUpcoming]);

  // Progressive horizontal infinite scroll for Upcoming Series
  useEffect(() => {
    const root = upcomingSeriesRailRef.current;
    const target = upcomingSeriesSentinelRef.current;
    if (
      !root ||
      !target ||
      upcomingSeriesLoading ||
      upcomingSeriesPage >= upcomingSeriesTotalPages
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreUpcomingSeries();
        }
      },
      { root, rootMargin: '0px 420px 0px 0px', threshold: 0.1 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [
    upcomingSeriesLoading,
    upcomingSeriesPage,
    upcomingSeriesTotalPages,
    loadMoreUpcomingSeries,
  ]);

  const scrollRail = (ref: React.RefObject<HTMLDivElement | null>, dir: -1 | 1) => {
    if (!ref.current) return;
    ref.current.scrollBy({ left: dir * 640, behavior: 'smooth' });
  };

  const hasMoreMovies = moviesPage < moviesTotalPages;
  const hasMoreSeries = seriesPage < seriesTotalPages;
  const hasMoreUpcoming = upcomingPage < upcomingTotalPages;
  const hasMoreUpcomingSeries = upcomingSeriesPage < upcomingSeriesTotalPages;

  return (
    <div className="space-y-16 sm:space-y-24 pb-10">
      {/* ============================================================
          SECTION 1: CENTRAL QUOTE (3D Floating Cinematic Stage)
          ============================================================ */}
      <section
        aria-label="Featured Cinema Quote"
        className="perspective-scene relative pt-10 sm:pt-14 pb-2 px-4 sm:px-6 lg:px-8 overflow-x-clip"
      >
        {/* Subtle floating 3D cinema elements orbiting behind the quote stage */}
        <div
          aria-hidden="true"
          className="pointer-events-none hidden md:flex items-center justify-center float-3d-a absolute left-[3%] lg:left-[6%] top-16 w-20 h-20 rounded-full border-2 border-[#c8ff2e]/45 bg-[#101817]/75 z-0"
          style={{
            boxShadow: '0 14px 32px rgba(0,0,0,0.65), 0 0 28px -6px rgba(200,255,46,0.45)',
          }}
        >
          <svg width="42" height="42" viewBox="0 0 64 64" className="spin-reel opacity-90">
            <circle cx="32" cy="32" r="26" fill="none" stroke="#c8ff2e" strokeWidth="3.5" />
            <circle cx="32" cy="14" r="4.5" fill="#ffd13b" />
            <circle cx="48" cy="26" r="4.5" fill="#20e6d2" />
            <circle cx="42" cy="45" r="4.5" fill="#c8ff2e" />
            <circle cx="22" cy="45" r="4.5" fill="#ff5a26" />
            <circle cx="16" cy="26" r="4.5" fill="#ff6b7a" />
            <circle cx="32" cy="32" r="6" fill="#0d1312" stroke="#f6f2e8" strokeWidth="2.5" />
          </svg>
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none hidden md:flex items-center justify-center float-3d-b absolute right-[3%] lg:right-[6%] top-28 w-16 h-20 rounded-2xl border-2 border-[#20e6d2]/55 bg-[#0e191a]/80 z-0"
          style={{
            boxShadow: '0 14px 30px rgba(0,0,0,0.65), 0 0 26px -6px rgba(32,230,210,0.45)',
          }}
        >
          <span className="font-mono-num font-bold text-[11px] tracking-widest text-[#20e6d2]">
            35MM
          </span>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20, rotateX: 8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
          whileHover={{ y: -4, rotateX: 1.5 }}
          transition={{ type: 'spring', stiffness: 220, damping: 24 }}
          className="quote-stage relative z-10 mx-auto max-w-4xl rounded-[24px] sm:rounded-[32px] px-4 sm:px-12 py-8 sm:py-13 text-center overflow-hidden"
        >
          {/* Continuously moving cinematic projector beams, texture & floating particles */}
          <div aria-hidden="true" className="quote-beam-a" />
          <div aria-hidden="true" className="quote-beam-b" />
          <div aria-hidden="true" className="quote-film-grain" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {[
              { left: '10%', bottom: '12%', size: 5, color: '#c8ff2e', dur: '9s', delay: '0s' },
              { left: '22%', bottom: '18%', size: 4, color: '#ffd13b', dur: '12s', delay: '1.8s' },
              { left: '38%', bottom: '8%', size: 3, color: '#20e6d2', dur: '10s', delay: '3.2s' },
              { left: '54%', bottom: '14%', size: 5, color: '#c8ff2e', dur: '11s', delay: '0.9s' },
              { left: '68%', bottom: '10%', size: 4, color: '#ff5a26', dur: '13s', delay: '2.4s' },
              { left: '82%', bottom: '16%', size: 5, color: '#20e6d2', dur: '9.5s', delay: '4.1s' },
              { left: '91%', bottom: '8%', size: 3, color: '#ffd13b', dur: '12.5s', delay: '1.2s' },
            ].map((p, i) => (
              <span
                key={i}
                className="quote-particle"
                style={{
                  left: p.left,
                  bottom: p.bottom,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  backgroundColor: p.color,
                  boxShadow: `0 0 10px ${p.color}`,
                  animationDuration: p.dur,
                  animationDelay: p.delay,
                }}
              />
            ))}
          </div>

          {/* Readability scrim protecting quote contrast against moving lights */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(9,14,14,0.28)_0%,rgba(9,14,14,0.72)_100%)]"
          />

          {/* Decorative cinema corner ticks */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-4 left-4 w-5 h-5 border-t-2 border-l-2 border-[#c8ff2e]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-4 right-4 w-5 h-5 border-t-2 border-r-2 border-[#20e6d2]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-4 left-4 w-5 h-5 border-b-2 border-l-2 border-[#ff5a26]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-4 right-4 w-5 h-5 border-b-2 border-r-2 border-[#ffd13b]"
          />

          <div className="relative perspective-scene">
            <AnimatePresence mode="wait">
              <motion.div
                key={currentQuote.id}
                initial={{ opacity: 0, rotateX: -28, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, rotateX: 0, y: 0, scale: 1 }}
                exit={{ opacity: 0, rotateX: 24, y: -14, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 280, damping: 24 }}
                className="flex flex-col items-center"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none select-none block font-display font-black text-[4rem] sm:text-[5rem] leading-[0.65] mb-3"
                  style={{
                    color: 'var(--accent-lime-text)',
                    textShadow: '0 4px 14px rgba(0,0,0,0.8), 0 0 28px var(--accent-lime-glow)',
                  }}
                >
                  &ldquo;
                </span>

                <blockquote className="font-display font-black text-xl sm:text-4xl lg:text-[2.85rem] leading-[1.24] text-[var(--ink-primary)] headline-extrude quote-editorial-caps">
                  {currentQuote.text}
                </blockquote>

                <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5 sm:gap-5">
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="h-[3px] w-9 rounded-full"
                      style={{
                        backgroundColor: 'var(--accent-tangerine)',
                        boxShadow: '0 0 12px var(--accent-tangerine-glow)',
                      }}
                    />
                    <cite className="not-italic font-mono-num text-xs sm:text-sm font-bold tracking-[0.16em] text-[var(--ink-primary)]">
                      {currentQuote.author}
                    </cite>
                  </div>
                  <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                    {currentQuote.source} ({currentQuote.year})
                  </span>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Quote index indicator dots + Next Quote button */}
          <div className="relative mt-7 flex flex-col sm:flex-row items-center justify-center gap-4">
            <div className="flex items-center gap-2" aria-label="Quote Selection">
              {CINEMA_QUOTES.map((q, idx) => {
                const active = idx === quoteIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setQuoteIdx(idx)}
                    aria-label={`Show Quote ${idx + 1}: ${q.author}`}
                    aria-pressed={active}
                    className="h-2.5 rounded-full transition-all duration-200 cursor-pointer border border-[#0c0f0e]"
                    style={{
                      width: active ? '26px' : '10px',
                      backgroundColor: active ? 'var(--accent-lime)' : 'var(--border-strong)',
                      boxShadow: active ? '0 0 12px var(--accent-lime-glow)' : 'none',
                    }}
                  />
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setQuoteIdx((prev) => (prev + 1) % CINEMA_QUOTES.length)}
              className="btn-3d btn-3d-lime px-5 py-2.5 text-[11px] tracking-wider"
            >
              <RefreshCw size={13} strokeWidth={2.7} />
              Next Quote
            </button>
          </div>
        </motion.div>

        {/* Bold Glowing 3D Bar Immediately Below Quote */}
        <motion.div
          whileHover={{ y: -3, scale: 1.005 }}
          transition={{ type: 'spring', stiffness: 360, damping: 24 }}
          className="relative z-10 mt-10 sm:mt-12 mx-auto max-w-7xl"
        >
          <div className="reel-divider-3d rounded-2xl px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="hidden sm:flex items-center gap-1.5" aria-hidden="true">
                {[0, 1, 2].map((n) => (
                  <span
                    key={n}
                    className="w-2.5 h-3.5 rounded-[3px] border border-[#0c0f0e]"
                    style={{
                      backgroundColor:
                        n === 0 ? '#c8ff2e' : n === 1 ? '#ffd13b' : '#20e6d2',
                      boxShadow:
                        n === 0
                          ? '0 0 10px rgba(200,255,46,0.65)'
                          : n === 1
                            ? '0 0 10px rgba(255,209,59,0.65)'
                            : '0 0 10px rgba(32,230,210,0.65)',
                    }}
                  />
                ))}
              </span>
              <span className="font-display font-black text-xs sm:text-sm tracking-[0.14em] text-[#f6f2e8]">
                Feature Screening Deck
              </span>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-center gap-2 w-full sm:w-auto">
              <a
                href="#top-movies-heading"
                className="btn-3d btn-3d-lime w-full sm:w-auto justify-center text-center px-3 py-2 sm:py-1.5 text-[11px] tracking-wider whitespace-nowrap"
              >
                Top Movies
              </a>
              <a
                href="#top-series-heading"
                className="btn-3d btn-3d-aqua w-full sm:w-auto justify-center text-center px-3 py-2 sm:py-1.5 text-[11px] tracking-wider whitespace-nowrap"
              >
                Top Series
              </a>
              <a
                href="#upcoming-movies-heading"
                className="btn-3d btn-3d-gold w-full sm:w-auto justify-center text-center px-3 py-2 sm:py-1.5 text-[11px] tracking-wider whitespace-nowrap"
              >
                Upcoming Movies
              </a>
              <a
                href="#upcoming-series-heading"
                className="btn-3d btn-3d-tangerine w-full sm:w-auto justify-center text-center px-3 py-2 sm:py-1.5 text-[11px] tracking-wider whitespace-nowrap"
              >
                Upcoming Series
              </a>
            </div>
          </div>
        </motion.div>
      </section>

      {/* ============================================================
          SECTION 2: TOP MOVIES (Movie Artwork Background)
          ============================================================ */}
      <section aria-labelledby="top-movies-heading" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="window-movies-bg rounded-[24px] sm:rounded-[32px] border-2 border-[#c8ff2e]/55 p-4 sm:p-8 transition-[border-color,box-shadow] duration-200 hover:border-[#c8ff2e]">
          <div className="flex flex-col items-center text-center gap-3.5 mb-5">
            <div>
              <p className="font-mono-num text-[11px] font-bold tracking-[0.18em] text-[#c8ff2e]">
                Section 02 / Highest Rated Movies ({movies.length})
              </p>
              <h2
                id="top-movies-heading"
                className="mt-1.5 font-display font-black text-3xl sm:text-4xl lg:text-5xl tracking-[-0.04em] text-[#f6f2e8] headline-extrude scroll-mt-24"
              >
                Top Movies
              </h2>
            </div>

            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              {hasMoreMovies && !moviesLoading && (
                <button
                  type="button"
                  disabled={moviesLoadingMore}
                  onClick={() => void loadMoreMovies()}
                  className="btn-3d btn-3d-lime px-4 py-2.5 text-[11px] tracking-wider"
                >
                  <Plus size={14} strokeWidth={3} />
                  {moviesLoadingMore ? 'Loading More...' : 'Load More Movies'}
                </button>
              )}
              <button
                type="button"
                onClick={() => scrollRail(movieRailRef, -1)}
                aria-label="Scroll Top Movies Left"
                className="btn-3d btn-3d-surface w-10 h-10 !p-0"
              >
                <ChevronLeft size={19} strokeWidth={2.6} />
              </button>
              <button
                type="button"
                onClick={() => scrollRail(movieRailRef, 1)}
                aria-label="Scroll Top Movies Right"
                className="btn-3d btn-3d-surface w-10 h-10 !p-0"
              >
                <ChevronRight size={19} strokeWidth={2.6} />
              </button>
            </div>
          </div>

          {moviesLoading && <PosterSkeletonRow count={6} />}

          {!moviesLoading && moviesError && (
            <div className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="font-display font-bold text-base text-[var(--ink-primary)]">
                  Could Not Load Top Movies
                </p>
                <p className="mt-1 text-sm text-[var(--ink-secondary)] max-w-2xl">{moviesError}</p>
              </div>
              {isTmdbConfigured && (
                <button
                  type="button"
                  onClick={() => void loadInitialMovies()}
                  className="btn-3d btn-3d-lime px-4 py-2.5 text-xs shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {!moviesLoading && !moviesError && movies.length === 0 && (
            <div className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              No Top Movies Were Returned By TMDB Right Now.
            </div>
          )}

          {!moviesLoading && !moviesError && movies.length > 0 && (
            <>
              <div ref={movieRailRef} className="poster-scroller" aria-label="Top Movies List">
                {movies.map((movie, idx) => (
                  <MediaPosterCard
                    key={movie.id}
                    item={movie}
                    index={idx}
                    variant="movie"
                    onAddToPlaylist={onAddMediaToPlaylist}
                    onOpenDetails={(it) =>
                      setDetailModalState({ media: it, isUpcoming: false })
                    }
                  />
                ))}

                {/* Progressive load sentinel inside horizontal rail */}
                <div
                  ref={movieSentinelRef}
                  className="shrink-0 w-44 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] p-4 text-center"
                >
                  {moviesLoadingMore ? (
                    <CinemaLoader compact label="Loading" />
                  ) : hasMoreMovies ? (
                    <button
                      type="button"
                      onClick={() => void loadMoreMovies()}
                      className="btn-3d btn-3d-lime px-3.5 py-2.5 text-[11px]"
                    >
                      Load More
                    </button>
                  ) : (
                    <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                      All Loaded
                    </span>
                  )}
                </div>
              </div>

              {moviesMoreError && (
                <div
                  role="alert"
                  className="mt-2 rounded-xl border-2 border-[#e63946] bg-[#e63946]/15 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[var(--ink-primary)]"
                >
                  <span>{moviesMoreError}</span>
                  <button
                    type="button"
                    onClick={() => void loadMoreMovies()}
                    className="btn-3d btn-3d-surface px-3 py-1.5 text-[11px] shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* ============================================================
          SECTION 3: TOP SERIES (Series Artwork Background)
          ============================================================ */}
      <section aria-labelledby="top-series-heading" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="window-series-bg rounded-[24px] sm:rounded-[32px] border-2 border-[#20e6d2]/55 p-4 sm:p-8 transition-[border-color,box-shadow] duration-200 hover:border-[#20e6d2]">
          <div className="flex flex-col items-center text-center gap-3.5 mb-5">
            <div>
              <p className="font-mono-num text-[11px] font-bold tracking-[0.18em] text-[#20e6d2]">
                Section 03 / Highest Rated Series ({series.length})
              </p>
              <h2
                id="top-series-heading"
                className="mt-1.5 font-display font-black text-3xl sm:text-4xl lg:text-5xl tracking-[-0.04em] text-[#f6f2e8] headline-extrude scroll-mt-24"
              >
                Top Series
              </h2>
            </div>

            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              {hasMoreSeries && !seriesLoading && (
                <button
                  type="button"
                  disabled={seriesLoadingMore}
                  onClick={() => void loadMoreSeries()}
                  className="btn-3d btn-3d-aqua px-4 py-2.5 text-[11px] tracking-wider"
                >
                  <Plus size={14} strokeWidth={3} />
                  {seriesLoadingMore ? 'Loading More...' : 'Load More Series'}
                </button>
              )}
              <button
                type="button"
                onClick={() => scrollRail(tvRailRef, -1)}
                aria-label="Scroll Top Series Left"
                className="btn-3d btn-3d-surface w-10 h-10 !p-0"
              >
                <ChevronLeft size={19} strokeWidth={2.6} />
              </button>
              <button
                type="button"
                onClick={() => scrollRail(tvRailRef, 1)}
                aria-label="Scroll Top Series Right"
                className="btn-3d btn-3d-surface w-10 h-10 !p-0"
              >
                <ChevronRight size={19} strokeWidth={2.6} />
              </button>
            </div>
          </div>

          {seriesLoading && <PosterSkeletonRow count={6} />}

          {!seriesLoading && seriesError && (
            <div className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="font-display font-bold text-base text-[var(--ink-primary)]">
                  Could Not Load Top Series
                </p>
                <p className="mt-1 text-sm text-[var(--ink-secondary)] max-w-2xl">{seriesError}</p>
              </div>
              {isTmdbConfigured && (
                <button
                  type="button"
                  onClick={() => void loadInitialSeries()}
                  className="btn-3d btn-3d-aqua px-4 py-2.5 text-xs shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {!seriesLoading && !seriesError && series.length === 0 && (
            <div className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              No Top Series Were Returned By TMDB Right Now.
            </div>
          )}

          {!seriesLoading && !seriesError && series.length > 0 && (
            <>
              <div
                ref={tvRailRef}
                className="poster-scroller poster-scroller-aqua"
                aria-label="Top Series List"
              >
                {series.map((show, idx) => (
                  <MediaPosterCard
                    key={show.id}
                    item={show}
                    index={idx}
                    variant="tv"
                    onAddToPlaylist={onAddMediaToPlaylist}
                    onOpenDetails={(it) =>
                      setDetailModalState({ media: it, isUpcoming: false })
                    }
                  />
                ))}

                {/* Progressive load sentinel inside horizontal rail */}
                <div
                  ref={tvSentinelRef}
                  className="shrink-0 w-44 flex flex-col items-center justify-center rounded-[22px] border-2 border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] p-4 text-center"
                >
                  {seriesLoadingMore ? (
                    <CinemaLoader compact label="Loading" />
                  ) : hasMoreSeries ? (
                    <button
                      type="button"
                      onClick={() => void loadMoreSeries()}
                      className="btn-3d btn-3d-aqua px-3.5 py-2.5 text-[11px]"
                    >
                      Load More
                    </button>
                  ) : (
                    <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                      All Loaded
                    </span>
                  )}
                </div>
              </div>

              {seriesMoreError && (
                <div
                  role="alert"
                  className="mt-2 rounded-xl border-2 border-[#e63946] bg-[#e63946]/15 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[var(--ink-primary)]"
                >
                  <span>{seriesMoreError}</span>
                  <button
                    type="button"
                    onClick={() => void loadMoreSeries()}
                    className="btn-3d btn-3d-surface px-3 py-1.5 text-[11px] shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* ============================================================
          SECTION 4: UPCOMING MOVIES
          ============================================================ */}
      <section aria-labelledby="upcoming-movies-heading" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="window-movies-bg rounded-[24px] sm:rounded-[32px] border-2 border-[#ffd13b]/55 p-4 sm:p-8 transition-[border-color,box-shadow] duration-200 hover:border-[#ffd13b]">
          <div className="flex flex-col items-center text-center gap-3.5 mb-5">
            <div>
              <p className="font-mono-num text-[11px] font-bold tracking-[0.18em] text-[#ffd13b]">
                Section 04 / Coming Soon ({upcomingMovies.length})
              </p>
              <h2
                id="upcoming-movies-heading"
                className="mt-1.5 font-display font-black text-3xl sm:text-4xl lg:text-5xl tracking-[-0.04em] text-[#f6f2e8] headline-extrude scroll-mt-24"
              >
                Upcoming Movies
              </h2>
            </div>

            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              {hasMoreUpcoming && !upcomingLoading && (
                <button
                  type="button"
                  disabled={upcomingLoadingMore}
                  onClick={() => void loadMoreUpcoming()}
                  className="btn-3d btn-3d-lime px-4 py-2.5 text-[11px] tracking-wider"
                >
                  <Plus size={14} strokeWidth={3} />
                  {upcomingLoadingMore ? 'Loading More...' : 'Load More Upcoming'}
                </button>
              )}
              <button
                type="button"
                onClick={() => scrollRail(upcomingRailRef, -1)}
                aria-label="Scroll Upcoming Movies Left"
                className="btn-3d btn-3d-surface w-10 h-10 !p-0"
              >
                <ChevronLeft size={19} strokeWidth={2.6} />
              </button>
              <button
                type="button"
                onClick={() => scrollRail(upcomingRailRef, 1)}
                aria-label="Scroll Upcoming Movies Right"
                className="btn-3d btn-3d-surface w-10 h-10 !p-0"
              >
                <ChevronRight size={19} strokeWidth={2.6} />
              </button>
            </div>
          </div>

          {upcomingLoading && <PosterSkeletonRow count={6} />}

          {!upcomingLoading && upcomingError && (
            <div className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="font-display font-bold text-base text-[var(--ink-primary)]">
                  Could Not Load Upcoming Movies
                </p>
                <p className="mt-1 text-sm text-[var(--ink-secondary)] max-w-2xl">
                  {upcomingError}
                </p>
              </div>
              {isTmdbConfigured && (
                <button
                  type="button"
                  onClick={() => void loadInitialUpcoming()}
                  className="btn-3d btn-3d-lime px-4 py-2.5 text-xs shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {!upcomingLoading && !upcomingError && upcomingMovies.length === 0 && (
            <div className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              No Upcoming Movies Were Returned By TMDB Right Now.
            </div>
          )}

          {!upcomingLoading && !upcomingError && upcomingMovies.length > 0 && (
            <>
              <div
                ref={upcomingRailRef}
                className="poster-scroller"
                aria-label="Upcoming Movies List"
              >
                {upcomingMovies.map((movie, idx) => (
                  <MediaPosterCard
                    key={movie.id}
                    item={movie}
                    index={idx}
                    variant="movie"
                    actionMode="view_more"
                    onAddToPlaylist={onAddMediaToPlaylist}
                    onOpenDetails={(it) =>
                      setDetailModalState({ media: it, isUpcoming: true })
                    }
                  />
                ))}

                <div
                  ref={upcomingSentinelRef}
                  className="shrink-0 w-44 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] p-4 text-center"
                >
                  {upcomingLoadingMore ? (
                    <CinemaLoader compact label="Loading" />
                  ) : hasMoreUpcoming ? (
                    <button
                      type="button"
                      onClick={() => void loadMoreUpcoming()}
                      className="btn-3d btn-3d-lime px-3.5 py-2.5 text-[11px]"
                    >
                      Load More
                    </button>
                  ) : (
                    <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                      All Loaded
                    </span>
                  )}
                </div>
              </div>

              {upcomingMoreError && (
                <div
                  role="alert"
                  className="mt-2 rounded-xl border-2 border-[#e63946] bg-[#e63946]/15 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[var(--ink-primary)]"
                >
                  <span>{upcomingMoreError}</span>
                  <button
                    type="button"
                    onClick={() => void loadMoreUpcoming()}
                    className="btn-3d btn-3d-surface px-3 py-1.5 text-[11px] shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* ============================================================
          SECTION 5: UPCOMING SERIES
          ============================================================ */}
      <section aria-labelledby="upcoming-series-heading" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="window-series-bg rounded-[24px] sm:rounded-[32px] border-2 border-[#ff5a26]/55 p-4 sm:p-8 transition-[border-color,box-shadow] duration-200 hover:border-[#ff5a26]">
          <div className="flex flex-col items-center text-center gap-3.5 mb-5">
            <div>
              <p className="font-mono-num text-[11px] font-bold tracking-[0.18em] text-[#ff7a4d]">
                Section 05 / Coming Soon Series ({upcomingSeries.length})
              </p>
              <h2
                id="upcoming-series-heading"
                className="mt-1.5 font-display font-black text-3xl sm:text-4xl lg:text-5xl tracking-[-0.04em] text-[#f6f2e8] headline-extrude scroll-mt-24"
              >
                Upcoming Series
              </h2>
            </div>

            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              {hasMoreUpcomingSeries && !upcomingSeriesLoading && (
                <button
                  type="button"
                  disabled={upcomingSeriesLoadingMore}
                  onClick={() => void loadMoreUpcomingSeries()}
                  className="btn-3d btn-3d-tangerine px-4 py-2.5 text-[11px] tracking-wider"
                >
                  <Plus size={14} strokeWidth={3} />
                  {upcomingSeriesLoadingMore ? 'Loading More...' : 'Load More Series'}
                </button>
              )}
              <button
                type="button"
                onClick={() => scrollRail(upcomingSeriesRailRef, -1)}
                aria-label="Scroll Upcoming Series Left"
                className="btn-3d btn-3d-surface w-10 h-10 !p-0"
              >
                <ChevronLeft size={19} strokeWidth={2.6} />
              </button>
              <button
                type="button"
                onClick={() => scrollRail(upcomingSeriesRailRef, 1)}
                aria-label="Scroll Upcoming Series Right"
                className="btn-3d btn-3d-surface w-10 h-10 !p-0"
              >
                <ChevronRight size={19} strokeWidth={2.6} />
              </button>
            </div>
          </div>

          {upcomingSeriesLoading && <PosterSkeletonRow count={6} />}

          {!upcomingSeriesLoading && upcomingSeriesError && (
            <div className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="font-display font-bold text-base text-[var(--ink-primary)]">
                  Could Not Load Upcoming Series
                </p>
                <p className="mt-1 text-sm text-[var(--ink-secondary)] max-w-2xl">
                  {upcomingSeriesError}
                </p>
              </div>
              {isTmdbConfigured && (
                <button
                  type="button"
                  onClick={() => void loadInitialUpcomingSeries()}
                  className="btn-3d btn-3d-tangerine px-4 py-2.5 text-xs shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {!upcomingSeriesLoading && !upcomingSeriesError && upcomingSeries.length === 0 && (
            <div className="rounded-2xl border-2 border-[var(--border-crisp)] bg-[var(--bg-inset)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              No Upcoming Series Were Returned By TMDB Right Now.
            </div>
          )}

          {!upcomingSeriesLoading && !upcomingSeriesError && upcomingSeries.length > 0 && (
            <>
              <div
                ref={upcomingSeriesRailRef}
                className="poster-scroller poster-scroller-aqua"
                aria-label="Upcoming Series List"
              >
                {upcomingSeries.map((show, idx) => (
                  <MediaPosterCard
                    key={show.id}
                    item={show}
                    index={idx}
                    variant="tv"
                    actionMode="view_more"
                    onAddToPlaylist={onAddMediaToPlaylist}
                    onOpenDetails={(it) =>
                      setDetailModalState({ media: it, isUpcoming: true })
                    }
                  />
                ))}

                <div
                  ref={upcomingSeriesSentinelRef}
                  className="shrink-0 w-44 flex flex-col items-center justify-center rounded-[22px] border-2 border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] p-4 text-center"
                >
                  {upcomingSeriesLoadingMore ? (
                    <CinemaLoader compact label="Loading" />
                  ) : hasMoreUpcomingSeries ? (
                    <button
                      type="button"
                      onClick={() => void loadMoreUpcomingSeries()}
                      className="btn-3d btn-3d-tangerine px-3.5 py-2.5 text-[11px]"
                    >
                      Load More
                    </button>
                  ) : (
                    <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                      All Loaded
                    </span>
                  )}
                </div>
              </div>

              {upcomingSeriesMoreError && (
                <div
                  role="alert"
                  className="mt-2 rounded-xl border-2 border-[#e63946] bg-[#e63946]/15 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[var(--ink-primary)]"
                >
                  <span>{upcomingSeriesMoreError}</span>
                  <button
                    type="button"
                    onClick={() => void loadMoreUpcomingSeries()}
                    className="btn-3d btn-3d-surface px-3 py-1.5 text-[11px] shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* ============================================================
          EXPANDABLE FAQ
          ============================================================ */}
      <FaqSection />

      {/* View More Details Modal (Trailer & Teaser ONLY for Upcoming Movies & Series) */}
      <MediaDetailModal
        media={detailModalState?.media ?? null}
        showTrailerLinks={detailModalState?.isUpcoming ?? false}
        onClose={() => setDetailModalState(null)}
        onAddToPlaylist={(media) => {
          setDetailModalState(null);
          onAddMediaToPlaylist(media);
        }}
      />
    </div>
  );
};
