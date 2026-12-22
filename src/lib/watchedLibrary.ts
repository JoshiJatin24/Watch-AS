import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  PlaylistWithItems,
  TmdbDetailedMetadata,
  WatchedUniqueTitle,
} from '../types';
import {
  fetchMediaDetailedMetadata,
  getCachedMediaMetadata,
  isTmdbConfigured,
} from './tmdb';
import { mediaKey } from './recommendationEngine';

/**
 * Derives unique watched titles across ALL playlists (single source of truth).
 * Deduplicates strictly by `${media_type}:${tmdb_id}` so appearing in multiple
 * playlists never double-counts a movie or TV series.
 */
export function extractUniqueWatchedTitles(
  playlists: PlaylistWithItems[]
): WatchedUniqueTitle[] {
  const byKey = new Map<string, WatchedUniqueTitle>();

  for (const pl of playlists) {
    for (const item of pl.items) {
      if (!item.watched) continue;
      const key = mediaKey(item.media_type, item.tmdb_id);
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.playlistNames.includes(pl.name)) {
          existing.playlistNames.push(pl.name);
        }
        if (!existing.poster_path && item.poster_path) {
          existing.poster_path = item.poster_path;
        }
        if (!existing.release_date && item.release_date) {
          existing.release_date = item.release_date;
        }
      } else {
        byKey.set(key, {
          key,
          tmdb_id: item.tmdb_id,
          media_type: item.media_type,
          title: item.title,
          poster_path: item.poster_path,
          release_date: item.release_date,
          playlistNames: [pl.name],
        });
      }
    }
  }

  return Array.from(byKey.values());
}

export interface LifetimeWatchStats {
  moviesWatched: number;
  seriesCompleted: number;
  totalTitlesWatched: number;
  totalWatched: number;
  watchedTitles: WatchedUniqueTitle[];
  watchedKeys: Set<string>;
}

export function computeLifetimeWatchStats(
  playlists: PlaylistWithItems[]
): LifetimeWatchStats {
  const watchedTitles = extractUniqueWatchedTitles(playlists);
  let moviesWatched = 0;
  let seriesCompleted = 0;
  const watchedKeys = new Set<string>();

  for (const entry of watchedTitles) {
    watchedKeys.add(entry.key);
    if (entry.media_type === 'movie') moviesWatched += 1;
    else seriesCompleted += 1;
  }

  const totalUnique = moviesWatched + seriesCompleted;

  return {
    moviesWatched,
    seriesCompleted,
    totalTitlesWatched: totalUnique,
    totalWatched: totalUnique,
    watchedTitles,
    watchedKeys,
  };
}

/**
 * Shared cached metadata enricher for watched playlist titles.
 * Reuses localStorage + memory cache so TMDB is never redundantly queried.
 */
export function useWatchedMetadata(watchedTitles: WatchedUniqueTitle[]): {
  metadataMap: Record<string, TmdbDetailedMetadata>;
  metadataLoading: boolean;
} {
  const [metadataMap, setMetadataMap] = useState<Record<string, TmdbDetailedMetadata>>(
    () => {
      const initial: Record<string, TmdbDetailedMetadata> = {};
      for (const w of watchedTitles) {
        const cached = getCachedMediaMetadata(w.tmdb_id, w.media_type);
        if (cached && Array.isArray(cached.keywords) && Array.isArray(cached.directors)) {
          initial[w.key] = cached;
        }
      }
      return initial;
    }
  );
  const [metadataLoading, setMetadataLoading] = useState(false);
  const inFlightRef = useRef<Set<string>>(new Set());

  const titleSignature = useMemo(
    () =>
      watchedTitles
        .map((w) => w.key)
        .sort()
        .join('|'),
    [watchedTitles]
  );

  useEffect(() => {
    if (watchedTitles.length === 0) return;

    const immediate: Record<string, TmdbDetailedMetadata> = {};
    const missing: WatchedUniqueTitle[] = [];

    for (const w of watchedTitles) {
      if (metadataMap[w.key]) continue;
      const cached = getCachedMediaMetadata(w.tmdb_id, w.media_type);
      if (cached && Array.isArray(cached.keywords) && Array.isArray(cached.directors)) {
        immediate[w.key] = cached;
      } else if (isTmdbConfigured && !inFlightRef.current.has(w.key)) {
        missing.push(w);
      }
    }

    if (Object.keys(immediate).length > 0) {
      setMetadataMap((prev) => ({ ...prev, ...immediate }));
    }

    if (missing.length === 0) return;

    let cancelled = false;
    const activeSet = inFlightRef.current;
    missing.forEach((w) => activeSet.add(w.key));
    setMetadataLoading(true);

    const run = async () => {
      const CONCURRENCY = 3;
      const batch: Record<string, TmdbDetailedMetadata> = {};

      for (let i = 0; i < missing.length; i += CONCURRENCY) {
        if (cancelled) break;
        const chunk = missing.slice(i, i + CONCURRENCY);
        const settled = await Promise.allSettled(
          chunk.map((w) => fetchMediaDetailedMetadata(w.tmdb_id, w.media_type))
        );
        settled.forEach((res, idx) => {
          const w = chunk[idx];
          if (res.status === 'fulfilled') {
            batch[w.key] = res.value;
          }
          activeSet.delete(w.key);
        });
      }

      if (!cancelled) {
        if (Object.keys(batch).length > 0) {
          setMetadataMap((prev) => ({ ...prev, ...batch }));
        }
        setMetadataLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      missing.forEach((w) => activeSet.delete(w.key));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [titleSignature]);

  return { metadataMap, metadataLoading };
}
