import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowUpRight,
  Clock,
  Flame,
  Newspaper,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { NewsArticle, NewsCategoryId } from '../../types';
import {
  NEWS_CATEGORIES,
  dedupeAndSortArticles,
  loadNewsBatch,
} from '../../lib/newsApi';
import { formatCalendarDate, formatRelativePublishedTime } from '../../lib/dateTz';
import { toTitleCase } from '../../lib/format';
import { CinemaLoader } from '../CinemaLoader';

export const NewsTab: React.FC = () => {
  const [category, setCategory] = useState<NewsCategoryId>('all');
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missingKey, setMissingKey] = useState(false);
  const [missingTable, setMissingTable] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, true>>({});

  const markImageFailed = useCallback((url: string) => {
    setFailedImages((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingMoreRef = useRef(false);
  const attemptedPagesRef = useRef<Set<string>>(new Set());
  const requestSeqRef = useRef(0);

  const loadInitial = useCallback(
    async (targetCategory: NewsCategoryId, forceRefresh: boolean) => {
      const seq = ++requestSeqRef.current;
      loadingMoreRef.current = false;
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setLoadingMore(false);
      setError(null);
      attemptedPagesRef.current.clear();
      attemptedPagesRef.current.add(`${targetCategory}:1`);

      const res = await loadNewsBatch({
        category: targetCategory,
        page: 1,
        forceRefresh,
      });

      if (seq !== requestSeqRef.current) return;

      setArticles(res.articles);
      setPage(1);
      setHasMore(res.hasMore);
      setLastFetchedAt(res.lastFetchedAt);
      setError(res.error);
      setMissingKey(res.missingKey);
      setMissingTable(res.missingTable);
      setLoading(false);
      setRefreshing(false);
    },
    []
  );

  useEffect(() => {
    void loadInitial(category, false);
  }, [category, loadInitial]);

  const loadNextBatch = useCallback(async () => {
    const nextPage = page + 1;
    const attemptKey = `${category}:${nextPage}`;
    if (
      loadingMoreRef.current ||
      loading ||
      refreshing ||
      !hasMore ||
      missingKey ||
      attemptedPagesRef.current.has(attemptKey)
    ) {
      return;
    }

    const seq = requestSeqRef.current;
    loadingMoreRef.current = true;
    attemptedPagesRef.current.add(attemptKey);
    setLoadingMore(true);

    try {
      const res = await loadNewsBatch({
        category,
        page: nextPage,
        forceRefresh: false,
      });

      if (seq !== requestSeqRef.current) return;

      let addedNew = 0;
      setArticles((prev) => {
        const beforeCount = prev.length;
        const merged = dedupeAndSortArticles([...prev, ...res.articles]);
        addedNew = merged.length - beforeCount;
        return merged;
      });

      setPage(nextPage);
      if (res.lastFetchedAt) setLastFetchedAt(res.lastFetchedAt);
      if (res.error) {
        setError(res.error);
        setHasMore(false);
      } else {
        setHasMore(res.hasMore && addedNew > 0);
      }
    } finally {
      if (seq === requestSeqRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [page, category, loading, refreshing, hasMore, missingKey]);

  // Automatic Infinite Scrolling via IntersectionObserver
  useEffect(() => {
    const target = sentinelRef.current;
    if (!target || loading || !hasMore || missingKey) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadNextBatch();
        }
      },
      { rootMargin: '280px 0px', threshold: 0.05 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [loading, hasMore, missingKey, loadNextBatch]);

  const visibleArticles = useMemo(() => {
    if (category === 'all') return articles;
    return articles.filter(
      (a) => a.categories.includes(category) || a.category === category
    );
  }, [articles, category]);

  const featured = visibleArticles[0] || null;
  const feedArticles = visibleArticles.slice(1);
  const activeCategoryMeta =
    NEWS_CATEGORIES.find((c) => c.id === category) || NEWS_CATEGORIES[0];

  const getCategoryLabel = (catId: string): string => {
    const found = NEWS_CATEGORIES.find((c) => c.id === catId);
    return toTitleCase(found?.label || catId.replace(/_/g, ' '));
  };

  return (
    <div className="space-y-8">
      {/* Upgraded Cinematic Entertainment News Header */}
      <section className="window-inside-hero-bg rounded-[24px] sm:rounded-[32px] border-2 border-[#ff5a26]/65 p-4 sm:p-8 space-y-5 sm:space-y-6">
        <div className="space-y-3">
          {/* Top Header Row: Icon + Heading on left, crisp Refresh icon button pinned top-right */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
              <div
                className="shrink-0 w-11 h-11 sm:w-14 sm:h-14 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center"
                style={{
                  backgroundColor: 'var(--accent-tangerine)',
                  color: '#0c0f0e',
                  boxShadow:
                    '0 1px 0 rgba(255,255,255,0.5) inset, 0 4px 0 0 var(--accent-tangerine-rim), 0 0 22px -4px var(--accent-tangerine-glow)',
                }}
              >
                <Newspaper size={22} strokeWidth={2.5} />
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="inline-flex items-center gap-1.5 font-mono-num text-[9.5px] sm:text-[10px] font-black tracking-[0.14em] text-[#ffd13b]">
                  <Flame size={11} />
                  {toTitleCase('Live Cinema & Series Desk')}
                </p>
                <h2 className="font-display font-black text-xl sm:text-4xl lg:text-[2.5rem] leading-[1.08] text-[#f6f2e8] headline-extrude break-words">
                  Entertainment News
                </h2>
              </div>
            </div>

            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void loadInitial(category, true)}
              aria-label="Refresh Entertainment News"
              title="Refresh News"
              className="shrink-0 btn-3d btn-3d-lime w-9 h-9 sm:w-auto sm:h-10 !p-0 sm:!px-4 text-[11px] tracking-wider whitespace-nowrap"
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">
                {refreshing ? 'Refreshing...' : 'Refresh'}
              </span>
            </button>
          </div>

          {/* Clean Subtle Status Strip Underneath */}
          {(visibleArticles.length > 0 || lastFetchedAt) && (
            <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10px] font-bold">
              {visibleArticles.length > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#354a45] bg-[#0b1312]/90 text-[#c8ff2e]">
                  {visibleArticles.length}{' '}
                  {visibleArticles.length === 1 ? 'Story Loaded' : 'Stories Loaded'}
                </span>
              )}
              {lastFetchedAt && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#354a45] bg-[#0b1312]/90 text-[#d5e2dc]">
                  <Clock size={11} className="text-[#20e6d2]" />
                  {toTitleCase(`Updated ${formatRelativePublishedTime(lastFetchedAt)}`)}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Category Filter Strip */}
        <div className="flex items-center gap-2 overflow-x-auto clean-scroll pt-1 pb-1">
          {NEWS_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border-2 font-display font-bold text-[11px] whitespace-nowrap transition-[transform,background-color,border-color] duration-150 hover:-translate-y-0.5 cursor-pointer"
                style={{
                  backgroundColor: active ? cat.accent : 'rgba(12, 20, 19, 0.94)',
                  borderColor: active ? '#0c0f0e' : '#3a524c',
                  color: active ? '#0c0f0e' : '#f4f8f6',
                  boxShadow: active
                    ? `0 3px 0 0 rgba(0,0,0,0.48), 0 0 20px -4px ${cat.accent}`
                    : '0 2px 0 0 #070a09',
                }}
              >
                {active && <Sparkles size={11} strokeWidth={2.8} />}
                {toTitleCase(cat.label)}
              </button>
            );
          })}
        </div>
      </section>

      {/* Honest Error / Setup Notice */}
      {(error || missingTable) && (
        <div
          role="alert"
          className="rounded-2xl border-2 p-5 flex items-start gap-3 text-xs sm:text-sm leading-relaxed"
          style={{
            backgroundColor: missingKey ? '#1f180b' : '#241012',
            borderColor: missingKey ? 'var(--accent-gold)' : '#ff5a69',
            color: missingKey ? '#ffe899' : '#ffd8dc',
          }}
        >
          <AlertCircle size={19} className="shrink-0 mt-0.5" />
          <div className="space-y-1">
            {error && <p className="font-bold">{toTitleCase(error)}</p>}
            {missingKey && (
              <p className="font-mono-num text-[11px] opacity-90">
                Add <code>GNEWS_API_KEY=&lt;your-key&gt;</code> To{' '}
                <code>supabase/functions/.env</code> (Local Dev) And Supabase Edge Function
                Secrets (Production), Then Restart The Dev Server.
              </p>
            )}
            {missingTable && (
              <p className="font-mono-num text-[11px] opacity-90">
                Run <code>supabase/migrations/006_news_and_releases.sql</code> In Supabase
                SQL Editor To Enable Persistent Article Caching.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Initial Loading Skeletons */}
      {loading ? (
        <div className="space-y-6">
          <div className="h-[360px] rounded-[30px] border-2 border-[#2d423e] bg-[#0e1716] animate-pulse flex items-center justify-center">
            <CinemaLoader compact label="Loading Entertainment News" />
          </div>
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-48 rounded-[26px] border-2 border-[#2d423e] bg-[#0e1716] animate-pulse"
              />
            ))}
          </div>
        </div>
      ) : visibleArticles.length === 0 ? (
        <section className="insights-cinema-bg rounded-[30px] py-16 px-6 text-center space-y-3">
          <Newspaper size={38} className="mx-auto text-[#4d6760]" />
          <h3 className="font-display font-black text-2xl text-[#f6f2e8]">
            {toTitleCase(`No News Available For ${activeCategoryMeta.label}`)}
          </h3>
          <p className="text-sm text-[#c3d1cb] max-w-md mx-auto">
            {missingKey
              ? toTitleCase(
                  'Configure Your GNews API Key To Start Streaming Live Entertainment Headlines.'
                )
              : toTitleCase('Try Selecting Another Category Or Click Refresh News.')}
          </p>
        </section>
      ) : (
        <>
          {/* Upgraded Featured Spotlight Story */}
          {featured && (
            <motion.article
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24 }}
              className="group relative rounded-[32px] overflow-hidden border-[2.5px] border-[#ffd13b]/75 bg-[#0b1211] min-h-[360px] sm:min-h-[420px] flex flex-col justify-end"
              style={{
                boxShadow:
                  '0 1px 0 rgba(255,255,255,0.16) inset, 0 10px 0 0 #070a09, 0 32px 70px -18px rgba(0,0,0,0.92), 0 0 46px -14px rgba(255,209,59,0.5)',
              }}
            >
              {/* Top Luminous Accent Strip */}
              <div
                aria-hidden="true"
                className="absolute top-0 left-0 right-0 h-1.5 z-20"
                style={{
                  background:
                    'linear-gradient(90deg, var(--accent-tangerine) 0%, var(--accent-gold) 48%, var(--accent-lime) 100%)',
                }}
              />

              {featured.image_url && !failedImages[featured.image_url] ? (
                <img
                  src={featured.image_url}
                  alt={featured.title}
                  decoding="async"
                  onError={() => markImageFailed(featured.image_url!)}
                  className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="absolute inset-0"
                  style={{
                    backgroundImage:
                      'radial-gradient(circle at 18% 25%, rgba(255,90,38,0.34), transparent 52%), radial-gradient(circle at 82% 72%, rgba(32,230,210,0.28), transparent 52%), linear-gradient(135deg, #0b1414 0%, #151c1b 100%)',
                  }}
                />
              )}
              <div
                aria-hidden="true"
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(8,12,12,0.16) 0%, rgba(8,12,12,0.62) 44%, rgba(8,12,12,0.97) 100%)',
                }}
              />

              <div className="relative z-10 p-6 sm:p-10 max-w-4xl space-y-4">
                <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10px] font-black">
                  <span
                    className="ink-sharp inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border-2 border-[#0c0f0e]"
                    style={{ backgroundColor: 'var(--accent-gold)', color: '#0c0f0e' }}
                  >
                    <Flame size={11} strokeWidth={2.8} />
                    Lead Story
                  </span>
                  <span
                    className="ink-sharp px-2.5 py-1 rounded-lg border border-[#0c0f0e]"
                    style={{ backgroundColor: activeCategoryMeta.accent, color: '#0c0f0e' }}
                  >
                    {getCategoryLabel(featured.category)}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg border border-[#4d6760] bg-black/70 text-[#f6f2e8]">
                    {toTitleCase(featured.source_name)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#dce6e1]">
                    <Clock size={11} className="text-[#ffd13b]" />
                    {toTitleCase(formatRelativePublishedTime(featured.published_at))} ·{' '}
                    {formatCalendarDate(featured.published_at)}
                  </span>
                </div>

                <h3
                  className="font-display font-black text-2xl sm:text-4xl lg:text-[2.55rem] text-[#f6f2e8] leading-[1.12]"
                  style={{ textShadow: '0 4px 18px rgba(0,0,0,0.95)' }}
                >
                  {toTitleCase(featured.title)}
                </h3>

                {featured.description && (
                  <p className="text-sm sm:text-base text-[#dfe9e4] line-clamp-2 max-w-3xl font-medium leading-relaxed">
                    {toTitleCase(featured.description)}
                  </p>
                )}

                <div className="pt-1">
                  <a
                    href={featured.article_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-3d btn-3d-tangerine px-6 py-3.5 text-xs tracking-wider"
                  >
                    Read Full Article
                    <ArrowUpRight size={15} strokeWidth={2.8} />
                  </a>
                </div>
              </div>
            </motion.article>
          )}

          {/* Upgraded Cinematic Horizontal News Article Bars */}
          {feedArticles.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2 px-1">
                <h3 className="font-display font-black text-xl sm:text-2xl text-[#f6f2e8] flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-6 rounded-full"
                    style={{
                      backgroundColor: 'var(--accent-lime)',
                      boxShadow: '0 0 14px var(--accent-lime-glow)',
                    }}
                  />
                  Latest Entertainment Stories
                </h3>
                <span className="font-mono-num text-[10px] font-bold text-[#a9bbb3]">
                  {toTitleCase('Scroll Down To Load More')}
                </span>
              </div>

              {feedArticles.map((article, idx) => {
                const accentHex =
                  NEWS_CATEGORIES.find((c) => c.id === article.category)?.accent ||
                  '#20e6d2';
                const storyNum = String(idx + 2).padStart(2, '0');

                return (
                  <motion.article
                    key={article.article_url}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: Math.min((idx % 6) * 0.03, 0.16) }}
                    className="group relative rounded-[26px] border-2 overflow-hidden flex flex-col md:flex-row transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-1"
                    style={{
                      borderColor: 'rgba(63, 94, 87, 0.82)',
                      backgroundColor: '#0e1716',
                      backgroundImage: `radial-gradient(circle at 100% 0%, ${accentHex}1c, transparent 42%), radial-gradient(circle at 12% 100%, rgba(200,255,46,0.08), transparent 48%), linear-gradient(135deg, #0d1615 0%, #121d1c 100%)`,
                      boxShadow:
                        '0 1px 0 rgba(255,255,255,0.11) inset, 0 7px 0 0 #070b0a, 0 24px 48px -18px rgba(0,0,0,0.9)',
                    }}
                  >
                    {/* Luminous Left Accent Edge */}
                    <span
                      aria-hidden="true"
                      className="hidden md:block absolute left-0 top-0 bottom-0 w-1.5 opacity-90"
                      style={{
                        backgroundColor: accentHex,
                        boxShadow: `0 0 18px ${accentHex}`,
                      }}
                    />

                    {/* Widescreen Article Thumbnail */}
                    <div className="relative md:w-[310px] lg:w-[356px] shrink-0 aspect-[16/10] md:aspect-auto md:min-h-[208px] overflow-hidden bg-[#0f1a19] border-b-2 md:border-b-0 md:border-r-2 border-[#0c0f0e]">
                      {article.image_url && !failedImages[article.image_url] ? (
                        <img
                          src={article.image_url}
                          alt={article.title}
                          loading="lazy"
                          decoding="async"
                          onError={() => markImageFailed(article.image_url!)}
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div
                          className="w-full h-full flex items-center justify-center text-[#5c7870]"
                          style={{
                            backgroundImage: `radial-gradient(circle at 50% 45%, ${accentHex}24, transparent 60%), linear-gradient(145deg, #0b1414, #141f1e)`,
                          }}
                        >
                          <Newspaper size={38} />
                        </div>
                      )}
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-black/72 via-black/10 to-black/20"
                      />

                      <div className="absolute top-3 left-3 md:left-4 right-3 flex items-center justify-between gap-2">
                        <span
                          className="ink-sharp px-2.5 py-1 rounded-lg border-2 border-[#0c0f0e] font-mono-num text-[10px] font-black"
                          style={{ backgroundColor: accentHex, color: '#0c0f0e' }}
                        >
                          {getCategoryLabel(article.category)}
                        </span>
                        <span className="font-mono-num text-[10px] font-black px-2 py-0.5 rounded-md border border-white/20 bg-black/65 text-[#ffd13b]">
                          #{storyNum}
                        </span>
                      </div>
                    </div>

                    {/* Structured High-Contrast Editorial Body */}
                    <div className="flex-1 p-5 sm:p-6 lg:p-7 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10px] font-bold">
                          <span
                            className="px-2.5 py-1 rounded-lg border border-[#2f4742] bg-[#091110]/90"
                            style={{ color: accentHex }}
                          >
                            {toTitleCase(article.source_name)}
                          </span>
                          <span className="px-2.5 py-1 rounded-lg border border-[#2f4742] bg-[#091110]/90 text-[#ffd13b]">
                            {formatCalendarDate(article.published_at)}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#2f4742] bg-[#091110]/90 text-[#cddbd5]">
                            <Clock size={11} className="text-[#20e6d2]" />
                            {toTitleCase(formatRelativePublishedTime(article.published_at))}
                          </span>
                        </div>

                        <h3 className="font-display font-black text-xl sm:text-2xl text-[#f6f2e8] leading-snug line-clamp-2 group-hover:text-[#c8ff2e] transition-colors">
                          {toTitleCase(article.title)}
                        </h3>

                        {article.description && (
                          <p className="text-sm text-[#d1dfda] leading-relaxed line-clamp-2 font-medium">
                            {toTitleCase(article.description)}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3.5 border-t border-[#293d39]">
                        <span className="font-mono-num text-[10px] font-bold text-[#a4b8b0]">
                          {toTitleCase('Original Publisher Source')}
                        </span>
                        <a
                          href={article.article_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-3d btn-3d-lime h-9 px-4 text-[11px] tracking-wider"
                        >
                          Read Article
                          <ArrowUpRight size={14} strokeWidth={2.8} />
                        </a>
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </section>
          )}

          {/* Infinite Scroll Sentinel & Loading / End-Of-Feed States */}
          <div ref={sentinelRef} className="pt-4 pb-2 flex flex-col items-center justify-center min-h-[76px]">
            {loadingMore && (
              <CinemaLoader compact label="Loading More Entertainment News" />
            )}
            {!loadingMore && !hasMore && visibleArticles.length > 0 && (
              <div className="rounded-2xl border-2 border-[#2d423e] bg-[#0e1716]/95 px-6 py-3.5 text-center font-mono-num text-xs font-bold text-[#c9d7d1]">
                {toTitleCase("You're All Caught Up — No More Articles Right Now")}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
