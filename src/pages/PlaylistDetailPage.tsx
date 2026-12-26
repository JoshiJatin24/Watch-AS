import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {
  ArrowDownAZ,
  ArrowLeft,
  ArrowUpDown,
  ArrowUpZA,
  CalendarClock,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Edit3,
  Layers,
  Plus,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AccentKey,
  AlphaDirection,
  DateDirection,
  PlaylistItem,
  SortMode,
} from '../types';
import { usePlaylists } from '../context/PlaylistContext';
import { usePreferences } from '../context/PreferencesContext';
import { useTracker } from '../context/TrackerContext';
import { getTodayIstIso } from '../lib/dateTz';
import { getAccentToken } from '../lib/accents';
import { getCachedMediaMetadata } from '../lib/tmdb';
import {
  copyTextToClipboard,
  formatPlaylistForCopy,
  formatReleaseYear,
  formatShortDate,
  padRank,
} from '../lib/format';
import { PosterArtwork } from '../components/PosterArtwork';
import { SortablePlaylistItem } from '../components/SortablePlaylistItem';
import { PlaylistFormModal } from '../components/PlaylistFormModal';
import { AddTitleModal } from '../components/AddTitleModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { CinemaLoader } from '../components/CinemaLoader';
import { EpisodeTrackerModal } from '../components/tracker/EpisodeTrackerModal';

/**
 * Picks a truly random index in [0, length - 1] using crypto randomness when available.
 */
function pickRandomIndex(length: number, excludeIndex?: number): number {
  if (length <= 1) return 0;
  const rand = () => {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return buf[0] / (0xffffffff + 1);
    }
    return Math.random();
  };

  let idx = Math.floor(rand() * length);
  if (excludeIndex !== undefined && idx === excludeIndex) {
    idx = (idx + 1 + Math.floor(rand() * (length - 1))) % length;
  }
  return idx;
}

export const PlaylistDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    playlists,
    getPlaylistById,
    loading,
    updatePlaylist,
    deletePlaylist,
    removeItemFromPlaylist,
    setMediaWatchedGlobal,
    reorderPlaylistItems,
  } = usePlaylists();
  const { pushToast } = usePreferences();
  const {
    getMediaLog,
    getSeriesEpisodeStats,
    upsertMediaLog,
    toggleMediaCalendarExclusion,
    removeMediaWatchedDate,
    markAllSeriesEpisodesWatched,
    clearSeriesEpisodesWatched,
    updateSeriesWatchedDate,
  } = useTracker();

  const playlist = id ? getPlaylistById(id) : undefined;
  const isRankedPlaylist = playlist ? playlist.is_ranked !== false : true;

  const [sortMode, setSortMode] = useState<SortMode>('rank');
  const [alphaDir, setAlphaDir] = useState<AlphaDirection>('asc');
  const [dateDir, setDateDir] = useState<DateDirection>('newest');
  const [watchFilterByPlaylist, setWatchFilterByPlaylist] = useState<
    Record<string, 'mixed' | 'watched' | 'not_watched'>
  >({});
  const watchFilter: 'mixed' | 'watched' | 'not_watched' = id
    ? watchFilterByPlaylist[id] ?? 'mixed'
    : 'mixed';
  const setWatchFilter = (next: 'mixed' | 'watched' | 'not_watched') => {
    if (!id) return;
    setWatchFilterByPlaylist((prev) => ({ ...prev, [id]: next }));
  };

  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletingPlaylist, setDeletingPlaylist] = useState(false);
  const [itemToRemove, setItemToRemove] = useState<PlaylistItem | null>(null);
  const [removingItem, setRemovingItem] = useState(false);
  const [copiedFlag, setCopiedFlag] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  // Pick Random modal state (strictly scoped to this playlist's items)
  const [randomOpen, setRandomOpen] = useState(false);
  const [pickedItemId, setPickedItemId] = useState<string | null>(null);
  const [trackingSeries, setTrackingSeries] = useState<PlaylistItem | null>(null);
  const [busyWatchedKeys, setBusyWatchedKeys] = useState<Record<string, boolean>>({});
  const handleCloseTracker = useCallback(() => setTrackingSeries(null), []);

  // Ensure unranked playlists never stay on 'rank' sort mode
  useEffect(() => {
    if (!isRankedPlaylist && sortMode === 'rank') {
      setSortMode('date_added');
    }
  }, [isRankedPlaylist, sortMode]);

  useEffect(() => {
    if (!randomOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRandomOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [randomOpen]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Strictly classify Watch Status for filtering inside every Watchlist.
  // Partially watched series ALWAYS belong in NOT WATCHED (never WATCHED).
  const isItemCompletelyWatched = useCallback(
    (item: PlaylistItem): boolean => {
      if (item.media_type === 'movie') return Boolean(item.watched);
      if (!item.watched) return false;
      const epStats = getSeriesEpisodeStats(item.tmdb_id);
      const cachedMeta = getCachedMediaMetadata(item.tmdb_id, 'tv');
      if (
        cachedMeta &&
        typeof cachedMeta.number_of_episodes === 'number' &&
        cachedMeta.number_of_episodes > 0 &&
        epStats.watchedCount > 0 &&
        epStats.watchedCount < cachedMeta.number_of_episodes
      ) {
        return false;
      }
      return true;
    },
    [getSeriesEpisodeStats]
  );

  const filterCounts = useMemo(() => {
    if (!playlist) return { watched: 0, notWatched: 0, mixed: 0 };
    let watched = 0;
    let notWatched = 0;
    for (const item of playlist.items) {
      if (isItemCompletelyWatched(item)) watched += 1;
      else notWatched += 1;
    }
    return { watched, notWatched, mixed: playlist.items.length };
  }, [playlist, isItemCompletelyWatched]);

  const displayedItems = useMemo(() => {
    if (!playlist) return [];
    const filtered =
      watchFilter === 'watched'
        ? playlist.items.filter((i) => isItemCompletelyWatched(i))
        : watchFilter === 'not_watched'
          ? playlist.items.filter((i) => !isItemCompletelyWatched(i))
          : [...playlist.items];

    if (isRankedPlaylist && sortMode === 'rank') {
      return filtered.sort((a, b) => a.rank - b.rank);
    }

    if (sortMode === 'alpha') {
      return filtered.sort((a, b) => {
        const cmp = a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
        return alphaDir === 'asc' ? cmp : -cmp;
      });
    }

    return filtered.sort((a, b) => {
      const ta = new Date(a.added_at).getTime();
      const tb = new Date(b.added_at).getTime();
      return dateDir === 'newest' ? tb - ta : ta - tb;
    });
  }, [
    playlist,
    watchFilter,
    isItemCompletelyWatched,
    isRankedPlaylist,
    sortMode,
    alphaDir,
    dateDir,
  ]);

  const activeDragItem = useMemo(
    () => playlist?.items.find((i) => i.id === activeDragId) ?? null,
    [playlist, activeDragId]
  );

  const pickedItem = useMemo(
    () => playlist?.items.find((i) => i.id === pickedItemId) ?? null,
    [playlist, pickedItemId]
  );

  if (loading && !playlist) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16">
        <div className="panel-3d rounded-[28px] py-12">
          <CinemaLoader label="Opening Watchlist Sleeve" />
        </div>
      </div>
    );
  }

  if (!playlist) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center space-y-5">
        <div className="panel-3d rounded-[28px] p-10 space-y-4">
          <h1 className="font-display font-black text-3xl text-[var(--ink-primary)]">
            Watchlist Not Found
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            This Watchlist May Have Been Deleted Or Belongs To A Different Account.
          </p>
          <Link
            to="/playlists"
            className="btn-3d btn-3d-lime px-5 py-3 text-xs tracking-wider"
          >
            <ArrowLeft size={15} />
            Back To Watchlists
          </Link>
        </div>
      </div>
    );
  }

  const accent = getAccentToken(playlist.accent_key);
  const topPosters = (
    isRankedPlaylist
      ? [...playlist.items].sort((a, b) => a.rank - b.rank)
      : [...playlist.items].sort(
          (a, b) => new Date(b.added_at).getTime() - new Date(a.added_at).getTime()
        )
  ).slice(0, 3);
  const movieCount = playlist.items.filter((i) => i.media_type === 'movie').length;
  const tvCount = playlist.items.filter((i) => i.media_type === 'tv').length;
  const watchedCount = playlist.items.filter((i) => i.watched).length;
  const isRankMode = isRankedPlaylist && sortMode === 'rank' && watchFilter === 'mixed';

  const handleSortClick = (next: SortMode) => {
    if (next === 'alpha') {
      if (sortMode === 'alpha') {
        setAlphaDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortMode('alpha');
      }
      return;
    }
    if (next === 'date_added') {
      if (sortMode === 'date_added') {
        setDateDir((prev) => (prev === 'newest' ? 'oldest' : 'newest'));
      } else {
        setSortMode('date_added');
      }
      return;
    }
    if (isRankedPlaylist) {
      setSortMode('rank');
    }
  };

  const handlePickRandom = () => {
    if (playlist.items.length === 0) return;
    const currentIdx = pickedItemId
      ? playlist.items.findIndex((i) => i.id === pickedItemId)
      : -1;
    const nextIdx = pickRandomIndex(
      playlist.items.length,
      currentIdx >= 0 ? currentIdx : undefined
    );
    const chosen = playlist.items[nextIdx];
    setPickedItemId(chosen.id);
    setRandomOpen(true);
  };

  const handleToggleWatched = async (item: PlaylistItem) => {
    const busyKey = `${item.media_type}:${item.tmdb_id}`;
    if (busyWatchedKeys[busyKey]) return;

    const nextWatched = !item.watched;
    const existingLog = getMediaLog(item.tmdb_id, item.media_type);
    const todayIso = getTodayIstIso();

    setBusyWatchedKeys((prev) => ({ ...prev, [busyKey]: true }));

    try {
      if (nextWatched) {
        if (item.media_type === 'tv') {
          const epRes = await markAllSeriesEpisodesWatched(
            item.tmdb_id,
            item.title,
            item.poster_path,
            todayIso,
            existingLog?.exclude_from_calendar ?? false
          );

          if (epRes.error && (epRes.data?.markedCount ?? 0) === 0) {
            console.error('[WATCH AS][Playlists] Could Not Mark Series Watched:', epRes.error);
            return;
          }

          if (epRes.error && epRes.data && epRes.data.failedSeasons.length > 0) {
            console.error('[WATCH AS][Playlists] Partial Season Sync Warning:', epRes.error);
            return;
          }

          const [plRes, logRes] = await Promise.all([
            setMediaWatchedGlobal(item.tmdb_id, 'tv', true),
            upsertMediaLog({
              tmdb_id: item.tmdb_id,
              media_type: 'tv',
              title: item.title,
              poster_path: item.poster_path,
              release_date: item.release_date,
              watched_on: todayIso,
            }),
          ]);

          if (plRes.error) {
            console.error('[WATCH AS][Playlists] Status Sync Failed:', plRes.error);
            return;
          }

          if (logRes.error) {
            console.error('[WATCH AS][Playlists] Watch Date Log Warning:', logRes.error);
          }
          return;
        }

        // Movie: mark globally across playlists + record actual watch date/time (preserves exclude_from_calendar)
        const plRes = await setMediaWatchedGlobal(item.tmdb_id, 'movie', true);
        if (plRes.error) {
          console.error('[WATCH AS][Playlists] Could Not Mark Movie Watched:', plRes.error);
          return;
        }

        const logRes = await upsertMediaLog({
          tmdb_id: item.tmdb_id,
          media_type: 'movie',
          title: item.title,
          poster_path: item.poster_path,
          release_date: item.release_date,
          watched_on: existingLog?.watched_on || todayIso,
        });

        if (logRes.error) {
          console.error('[WATCH AS][Playlists] Calendar Log Warning:', logRes.error);
        }
      } else {
        // Unwatch globally + clear watch date/time (preserves exclude_from_calendar!)
        const plRes = await setMediaWatchedGlobal(item.tmdb_id, item.media_type, false);
        if (plRes.error) {
          console.error('[WATCH AS][Playlists] Could Not Update Status:', plRes.error);
          return;
        }

        const logPromise = removeMediaWatchedDate(item.tmdb_id, item.media_type);
        const epPromise =
          item.media_type === 'tv'
            ? clearSeriesEpisodesWatched(item.tmdb_id)
            : Promise.resolve({ error: null });

        const [logRes, epRes] = await Promise.all([logPromise, epPromise]);
        if (logRes.error || epRes.error) {
          console.error(
            '[WATCH AS][Playlists] Partial Reset Warning:',
            logRes.error || epRes.error
          );
        }
      }
    } finally {
      setBusyWatchedKeys((prev) => {
        const next = { ...prev };
        delete next[busyKey];
        return next;
      });
    }
  };

  const handleToggleCalendarExclusion = async (item: PlaylistItem) => {
    const existingLog = getMediaLog(item.tmdb_id, item.media_type);
    const nextExclude = !(existingLog?.exclude_from_calendar ?? false);
    const res = await toggleMediaCalendarExclusion(
      {
        tmdb_id: item.tmdb_id,
        media_type: item.media_type,
        title: item.title,
        poster_path: item.poster_path,
        release_date: item.release_date,
      },
      nextExclude
    );
    if (res.error) {
      console.error('[WATCH AS][Playlists] Calendar Setting Failed:', res.error);
    }
  };

  const handleChangeWatchedDate = async (item: PlaylistItem, nextDate: string) => {
    if (!nextDate) return;
    const res = await upsertMediaLog({
      tmdb_id: item.tmdb_id,
      media_type: item.media_type,
      title: item.title,
      poster_path: item.poster_path,
      release_date: item.release_date,
      watched_on: nextDate,
    });
    if (res.error) {
      console.error('[WATCH AS][Playlists] Could Not Update Watch Date:', res.error);
      return;
    }

    if (item.media_type === 'tv') {
      const epRes = await updateSeriesWatchedDate(item.tmdb_id, nextDate);
      if (epRes.error) {
        console.error('[WATCH AS][Playlists] Episode Date Sync Failed:', epRes.error);
      }
    }
  };

  const commitOrder = async (orderedIds: string[]) => {
    await reorderPlaylistItems(playlist.id, orderedIds);
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || active.id === over.id || !isRankMode) return;

    const oldIndex = displayedItems.findIndex((i) => i.id === active.id);
    const newIndex = displayedItems.findIndex((i) => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const reordered = arrayMove(displayedItems, oldIndex, newIndex);
    void commitOrder(reordered.map((i) => i.id));
  };

  const handleMoveRelative = (index: number, delta: -1 | 1) => {
    if (!isRankMode) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= displayedItems.length) return;
    const reordered = arrayMove(displayedItems, index, targetIdx);
    void commitOrder(reordered.map((i) => i.id));
  };

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(formatPlaylistForCopy(playlist));
    if (ok) {
      setCopiedFlag(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopiedFlag(false);
      }, 2000);
    } else {
      console.error('[WATCH AS][Playlists] Could Not Copy Playlist Text');
    }
  };

  const handleEditSubmit = async (values: {
    name: string;
    description: string;
    accent_key: AccentKey;
    is_ranked: boolean;
  }) => {
    const res = await updatePlaylist(playlist.id, values);
    return { error: res.error };
  };

  const handleConfirmDeletePlaylist = async () => {
    setDeletingPlaylist(true);
    const name = playlist.name;
    const res = await deletePlaylist(playlist.id);
    setDeletingPlaylist(false);
    setDeleteOpen(false);
    if (res.error) {
      pushToast({ title: 'Delete Failed', description: res.error, tone: 'error' });
    } else {
      pushToast({ title: `Deleted "${name}"`, tone: 'tangerine' });
      navigate('/playlists', { replace: true });
    }
  };

  const handleConfirmRemoveItem = async () => {
    if (!itemToRemove) return;
    setRemovingItem(true);
    const removedItem = itemToRemove;
    const title = removedItem.title;
    const existsElsewhere = playlists.some(
      (pl) =>
        pl.id !== playlist.id &&
        pl.items.some(
          (i) => i.tmdb_id === removedItem.tmdb_id && i.media_type === removedItem.media_type
        )
    );
    const res = await removeItemFromPlaylist(playlist.id, removedItem.id);
    if (!res.error && removedItem.media_type === 'tv' && !existsElsewhere) {
      const [epRes, logRes] = await Promise.all([
        clearSeriesEpisodesWatched(removedItem.tmdb_id),
        removeMediaWatchedDate(removedItem.tmdb_id, 'tv'),
      ]);
      if (epRes.error) {
        console.error('[WATCH AS][Tracker] Failed To Unwatch Series Episodes On Remove:', epRes.error);
      }
      if (logRes.error) {
        console.error('[WATCH AS][Tracker] Failed To Clear Series Watch Date On Remove:', logRes.error);
      }
    }
    setRemovingItem(false);
    setItemToRemove(null);
    if (res.error) {
      pushToast({ title: 'Remove Failed', description: res.error, tone: 'error' });
    } else {
      if (pickedItemId === removedItem.id) {
        setRandomOpen(false);
        setPickedItemId(null);
      }
      if (trackingSeries?.id === removedItem.id) {
        setTrackingSeries(null);
      }
      pushToast({ title: `Removed "${title}"`, tone: 'tangerine' });
    }
  };

  return (
    <div className="print-playlist-sheet mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-20 space-y-8">
      {/* Back breadcrumb */}
      <div className="no-print">
        <Link
          to="/playlists"
          className="inline-flex items-center gap-2 font-mono-num text-xs font-bold tracking-[0.14em] text-[var(--ink-secondary)] hover:text-[var(--accent-lime-text)] transition-colors"
        >
          <ArrowLeft size={15} strokeWidth={2.6} />
          All Watchlists
        </Link>
      </div>

      {/* Print-only clean header */}
      <div className="print-only border-b-2 border-black pb-4 mb-6">
        <p className="text-xs font-bold tracking-widest">WATCH AS Playlist</p>
        <h1 className="text-3xl font-black mt-1">{playlist.name}</h1>
        {playlist.description && <p className="text-sm mt-2">{playlist.description}</p>}
        <p className="text-xs mt-2">
          {playlist.items.length} Titles ({movieCount} Movies, {tvCount} Series, {watchedCount}{' '}
          Watched) | Updated {formatShortDate(playlist.updated_at)}
        </p>
      </div>

      {/* Crown-Jewel Dimensional Playlist Header Banner — Inside Artwork */}
      <section
        className="window-inside-hero-bg no-print relative rounded-[32px] border-2 p-6 sm:p-9 lg:p-11 overflow-hidden"
        style={{
          borderColor: accent.solid,
          boxShadow: `0 1px 0 rgba(255,255,255,0.12) inset, 0 28px 58px -18px rgba(0,0,0,0.86), 0 6px 0 0 #090c0b, 0 0 46px -14px ${accent.glow}`,
        }}
      >
        <div className="grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 space-y-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="ink-sharp font-mono-num text-[11px] font-bold tracking-[0.14em] px-3 py-1 rounded-xl border-2 border-[#0c0f0e]"
                style={{
                  backgroundColor: accent.solid,
                  color: accent.ink,
                  boxShadow: '0 2px 0 0 #0c0f0e',
                }}
              >
                {playlist.items.length} {playlist.items.length === 1 ? 'Title' : 'Titles'}
              </span>
              <span className="font-mono-num text-[11px] text-[#d5dfd9] px-3 py-1 rounded-xl border border-[#4a625c] bg-[#0e1514]/88">
                {movieCount} Movies / {tvCount} Series
              </span>
              <span className="font-mono-num text-[11px] text-[#c8ff2e] px-3 py-1 rounded-xl border border-[#c8ff2e]/45 bg-[#0e1514]/88">
                {watchedCount} / {playlist.items.length} Watched
              </span>
              <span className="font-mono-num text-[11px] text-[#ffd13b] px-3 py-1 rounded-xl border border-[#ffd13b]/40 bg-[#0e1514]/88">
                {isRankedPlaylist ? 'Ranked List' : 'Unranked List'}
              </span>
            </div>

            <h1 className="font-display font-black text-3xl sm:text-5xl tracking-[-0.04em] leading-[1.06] text-[#f6f2e8] headline-extrude">
              {playlist.name}
            </h1>

            {playlist.description && (
              <p className="text-sm sm:text-base leading-relaxed text-[#e0e8e3] max-w-2xl">
                {playlist.description}
              </p>
            )}

            {/* Action buttons cleanly aligned in balanced grid (mobile) / flex row (desktop) */}
            <div className="pt-2 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="btn-3d btn-3d-lime h-10 justify-center px-4 text-xs tracking-wider whitespace-nowrap col-span-2 sm:col-span-1"
                style={{
                  backgroundColor: accent.solid,
                  boxShadow: `0 1px 0 rgba(255,255,255,0.5) inset, 0 4px 0 0 ${accent.rim}, 0 8px 18px -6px ${accent.glow}`,
                }}
              >
                <Plus size={15} strokeWidth={3} />
                Add Title
              </button>

              <button
                type="button"
                disabled={playlist.items.length === 0}
                onClick={handlePickRandom}
                className="btn-3d btn-3d-tangerine h-10 justify-center px-4 text-xs tracking-wider whitespace-nowrap"
                title={
                  playlist.items.length === 0
                    ? 'Add At Least One Title To Pick Randomly'
                    : 'Pick A Random Title From This Watchlist'
                }
              >
                <Shuffle size={14} strokeWidth={2.7} />
                Pick Random
              </button>

              <button
                type="button"
                onClick={() => void handleCopy()}
                className="btn-3d btn-3d-surface h-10 justify-center px-4 text-xs tracking-wider whitespace-nowrap"
              >
                {copiedFlag ? <Check size={14} strokeWidth={3} /> : <Copy size={14} />}
                {copiedFlag ? 'Copied' : 'Copy List'}
              </button>

              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="btn-3d btn-3d-surface h-10 justify-center px-4 text-xs tracking-wider whitespace-nowrap"
              >
                <Edit3 size={14} />
                Edit
              </button>

              <button
                type="button"
                onClick={() => setDeleteOpen(true)}
                className="btn-3d btn-3d-surface h-10 justify-center px-4 text-xs tracking-wider whitespace-nowrap hover:!border-[#e63946] hover:!text-[#ff6b7a]"
              >
                <Trash2 size={14} />
                Delete
              </button>
            </div>
          </div>

          {/* Right layered 3D poster stack */}
          <div className="lg:col-span-4 hidden sm:flex items-center justify-center lg:justify-end min-h-[190px]">
            {topPosters.length > 0 ? (
              <div className="relative w-56 h-48 flex items-center justify-center">
                {topPosters.map((item, idx) => {
                  const transforms = [
                    'rotate(-10deg) translate(-34px, 6px)',
                    'rotate(0deg) translate(0px, -6px)',
                    'rotate(10deg) translate(34px, 8px)',
                  ];
                  return (
                    <div
                      key={item.id}
                      className="absolute w-28 aspect-[2/3] rounded-2xl overflow-hidden border-2 border-[#0c0f0e]"
                      style={{
                        transform: topPosters.length === 1 ? 'rotate(-3deg)' : transforms[idx],
                        zIndex: idx === 0 ? 30 : 20 - idx,
                        boxShadow: `0 16px 32px rgba(0,0,0,0.7), 0 0 22px -8px ${accent.glow}`,
                      }}
                    >
                      <PosterArtwork
                        posterPath={item.poster_path}
                        title={item.title}
                        mediaType={item.media_type}
                        size="w342"
                        className="w-full h-full"
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className="surface-inset-textured w-36 h-48 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 -rotate-3"
                style={{ borderColor: accent.solid }}
              >
                <span className="font-display font-black text-3xl" style={{ color: accent.textVar }}>
                  00
                </span>
                <span className="font-mono-num text-[10px] tracking-[0.14em] text-[var(--ink-muted)]">
                  Empty Reel
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Watch Status Filter + Sorting Control Bar — Static */}
      <section
        aria-label="Watchlist Sorting Controls"
        className="window-inside-bar-bg no-print relative rounded-2xl border-2 border-[#ff5a26]/45 p-3 sm:p-3.5 flex flex-col gap-3"
        style={{
          boxShadow:
            '0 1px 0 rgba(255,255,255,0.1) inset, 0 10px 24px -12px rgba(0,0,0,0.75)',
        }}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          {/* Watch Status Segmented Control: WATCHED | NOT WATCHED | MIXED */}
          <div
            role="group"
            aria-label="Watch Status Filter"
            className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex items-stretch gap-1 p-1 sm:p-1.5 rounded-2xl border-2 border-[#2f4540] bg-[#080f0e] self-center lg:self-start min-w-0"
            style={{
              boxShadow:
                '0 1px 0 rgba(255,255,255,0.06) inset, 0 5px 0 0 #060908',
            }}
          >
            {(
              [
                {
                  id: 'watched' as const,
                  label: 'Watched',
                  count: filterCounts.watched,
                  icon: CheckCircle2,
                  activeBg: '#c8ff2e',
                  activeRim: '#7ea800',
                  activeText: '#0c0f0e',
                  idleAccent: '#c8ff2e',
                },
                {
                  id: 'not_watched' as const,
                  label: 'Unwatched',
                  count: filterCounts.notWatched,
                  icon: Circle,
                  activeBg: '#20e6d2',
                  activeRim: '#008a7c',
                  activeText: '#0c0f0e',
                  idleAccent: '#20e6d2',
                },
                {
                  id: 'mixed' as const,
                  label: 'Mixed',
                  count: filterCounts.mixed,
                  icon: Layers,
                  activeBg: '#ffd13b',
                  activeRim: '#a87d00',
                  activeText: '#0c0f0e',
                  idleAccent: '#ffd13b',
                },
              ]
            ).map((opt) => {
              const active = watchFilter === opt.id;
              const Icon = opt.icon;
              return (
                <motion.button
                  key={opt.id}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  aria-pressed={active}
                  onClick={() => setWatchFilter(opt.id)}
                  className="relative h-9 px-1.5 sm:px-3.5 rounded-xl font-display font-bold text-[10px] sm:text-xs whitespace-nowrap inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer select-none min-w-0"
                  style={{
                    color: active ? opt.activeText : '#c4d4cd',
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="watchlist-filter-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-xl border-2 border-[#0c0f0e]"
                      style={{
                        backgroundColor: opt.activeBg,
                        boxShadow: `0 2.5px 0 0 ${opt.activeRim}`,
                      }}
                    />
                  )}
                  <Icon
                    size={13}
                    strokeWidth={2.7}
                    className="relative z-10 shrink-0 hidden min-[390px]:inline"
                    style={{ color: active ? opt.activeText : opt.idleAccent }}
                  />
                  <span className="relative z-10 truncate">{opt.label}</span>
                  <span
                    className="relative z-10 font-mono-num text-[9px] sm:text-[10px] font-bold px-1 sm:px-1.5 py-0.5 rounded-md leading-none shrink-0"
                    style={{
                      backgroundColor: active
                        ? 'rgba(12, 15, 14, 0.18)'
                        : '#13201e',
                      color: active ? opt.activeText : opt.idleAccent,
                    }}
                  >
                    {opt.count}
                  </span>
                </motion.button>
              );
            })}
          </div>

          <div className="w-full lg:w-auto flex flex-col sm:flex-row sm:items-center justify-center lg:justify-end gap-2">
            <span className="font-mono-num text-[10px] font-bold tracking-[0.14em] text-[var(--ink-muted)] text-center sm:text-left sm:mr-1">
              Sort By
            </span>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
              {isRankedPlaylist && (
                <button
                  type="button"
                  onClick={() => handleSortClick('rank')}
                  aria-pressed={sortMode === 'rank'}
                  className={`btn-3d h-8 justify-center px-3 text-[10px] tracking-wider whitespace-nowrap ${
                    sortMode === 'rank' ? 'btn-3d-lime' : 'btn-3d-surface'
                  }`}
                >
                  <ArrowUpDown size={12} strokeWidth={2.6} />
                  Rank
                </button>
              )}

              <button
                type="button"
                onClick={() => handleSortClick('alpha')}
                aria-pressed={sortMode === 'alpha'}
                className={`btn-3d h-8 justify-center px-3 text-[10px] tracking-wider whitespace-nowrap ${
                  sortMode === 'alpha' ? 'btn-3d-aqua' : 'btn-3d-surface'
                }`}
              >
                {sortMode === 'alpha' && alphaDir === 'desc' ? (
                  <ArrowUpZA size={12} strokeWidth={2.6} />
                ) : (
                  <ArrowDownAZ size={12} strokeWidth={2.6} />
                )}
                A–Z {sortMode === 'alpha' ? (alphaDir === 'asc' ? '(Asc)' : '(Desc)') : ''}
              </button>

              <button
                type="button"
                onClick={() => handleSortClick('date_added')}
                aria-pressed={sortMode === 'date_added'}
                className={`btn-3d h-8 justify-center px-3 text-[10px] tracking-wider whitespace-nowrap ${
                  sortMode === 'date_added' ? 'btn-3d-tangerine' : 'btn-3d-surface'
                }`}
              >
                <CalendarClock size={12} strokeWidth={2.6} />
                Date Added{' '}
                {sortMode === 'date_added' ? (dateDir === 'newest' ? '(New)' : '(Old)') : ''}
              </button>
            </div>
          </div>
        </div>

        <p className="font-mono-num text-[10px] text-[var(--ink-muted)] text-center lg:text-right">
          {watchFilter !== 'mixed'
            ? `Showing ${watchFilter === 'watched' ? 'Completely Watched' : 'Unwatched & Partial'} Titles · Switch To Mixed To Reorder`
            : !isRankedPlaylist
              ? 'Unranked Watchlist'
              : isRankMode
                ? 'Drag Handles Or Use Arrows To Rank'
                : 'Switch To Rank To Reorder Manually'}
        </p>
      </section>

      {/* Playlist Entries */}
      {playlist.items.length === 0 ? (
        <section className="window-inside-empty-bg rounded-[32px] border-2 border-[#ff5a26]/50 p-10 sm:p-16 text-center space-y-5 shadow-[0_24px_56px_-18px_rgba(0,0,0,0.85)]">
          <div
            className="mx-auto w-20 h-20 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center rotate-3"
            style={{
              backgroundColor: accent.solid,
              color: '#0c0f0e',
              boxShadow: `0 5px 0 0 ${accent.rim}, 0 0 28px -4px ${accent.glow}`,
            }}
          >
            <Plus size={36} strokeWidth={3} />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h2 className="font-display font-black text-2xl text-[var(--ink-primary)]">
              No Titles Queued Yet
            </h2>
            <p className="text-sm text-[var(--ink-secondary)]">
              Search TMDB To Pull Real Movie And TV Series Posters, Release Years, And Metadata
              Right Into This Watchlist.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="btn-3d btn-3d-lime px-6 py-3.5 text-xs tracking-wider"
          >
            <Plus size={16} strokeWidth={3} />
            Add First Title
          </button>
        </section>
      ) : displayedItems.length === 0 ? (
        <section className="window-inside-empty-bg rounded-[28px] border-2 border-[#354a45] p-10 sm:p-14 text-center space-y-4">
          <h2 className="font-display font-black text-xl sm:text-2xl text-[var(--ink-primary)]">
            {watchFilter === 'watched'
              ? 'No Completely Watched Titles Yet'
              : 'All Titles In This Watchlist Are Watched'}
          </h2>
          <p className="text-xs sm:text-sm text-[var(--ink-secondary)] max-w-md mx-auto">
            {watchFilter === 'watched'
              ? 'Partially Watched Series Stay Under Not Watched Until Every Episode Is Completed.'
              : 'Switch Back To Mixed To View All Titles Or Reorder Your Watchlist.'}
          </p>
          <button
            type="button"
            onClick={() => setWatchFilter('mixed')}
            className="btn-3d btn-3d-tangerine px-5 py-2.5 text-xs tracking-wider"
          >
            Show Mixed (All Titles)
          </button>
        </section>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={displayedItems.map((i) => i.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-3.5">
              {displayedItems.map((item, idx) => {
                const log = getMediaLog(item.tmdb_id, item.media_type);
                const epStats =
                  item.media_type === 'tv' ? getSeriesEpisodeStats(item.tmdb_id) : null;
                return (
                  <SortablePlaylistItem
                    key={item.id}
                    item={item}
                    index={idx}
                    totalCount={displayedItems.length}
                    isRankedPlaylist={isRankedPlaylist}
                    isRankMode={isRankMode}
                    accent={accent}
                    excludedFromCalendar={log?.exclude_from_calendar ?? false}
                    trackedEpisodesCount={epStats?.watchedCount ?? 0}
                    watchedOn={log?.watched_on ? log.watched_on.slice(0, 10) : null}
                    busyWatched={Boolean(busyWatchedKeys[`${item.media_type}:${item.tmdb_id}`])}
                    onMoveUp={() => handleMoveRelative(idx, -1)}
                    onMoveDown={() => handleMoveRelative(idx, 1)}
                    onToggleWatched={() => void handleToggleWatched(item)}
                    onChangeWatchedDate={(nextDate) =>
                      void handleChangeWatchedDate(item, nextDate)
                    }
                    onToggleCalendarExclusion={() =>
                      void handleToggleCalendarExclusion(item)
                    }
                    onTrackEpisodes={
                      item.media_type === 'tv'
                        ? () => setTrackingSeries(item)
                        : undefined
                    }
                    onRemove={() => setItemToRemove(item)}
                  />
                );
              })}
            </div>
          </SortableContext>

          <DragOverlay dropAnimation={null}>
            {activeDragItem ? (
              <div
                className="surface-cinematic rounded-2xl border-2 p-3.5 sm:p-4 flex items-center gap-4 rotate-1"
                style={{
                  borderColor: accent.solid,
                  boxShadow: `0 24px 50px rgba(0,0,0,0.85), 0 0 32px -4px ${accent.glow}`,
                }}
              >
                {isRankedPlaylist && (
                  <div
                    className="ink-sharp w-12 h-12 rounded-xl border-2 border-[#0c0f0e] flex items-center justify-center font-display font-black text-lg"
                    style={{ backgroundColor: accent.solid, color: '#0c0f0e' }}
                  >
                    {padRank(activeDragItem.rank)}
                  </div>
                )}
                <div className="w-11 aspect-[2/3] rounded-lg overflow-hidden border border-[#0c0f0e]">
                  <PosterArtwork
                    posterPath={activeDragItem.poster_path}
                    title={activeDragItem.title}
                    mediaType={activeDragItem.media_type}
                    size="w185"
                    className="w-full h-full"
                  />
                </div>
                <div>
                  <p className="font-display font-bold text-base text-[var(--ink-primary)]">
                    {activeDragItem.title}
                  </p>
                  <p className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                    {formatReleaseYear(activeDragItem.release_date)} / Dropping Into Place
                  </p>
                </div>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {/* Pick Random Reveal Modal */}
      <AnimatePresence>
        {randomOpen && pickedItem && (
          <div
            className="fixed inset-0 z-[125] flex items-center justify-center p-4 no-print"
            role="dialog"
            aria-modal="true"
            aria-labelledby="random-pick-title"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setRandomOpen(false)}
              className="absolute inset-0 bg-black/75"
            />

            <motion.div
              key={pickedItem.id}
              initial={{ opacity: 0, scale: 0.88, y: 24, rotate: -1.5 }}
              animate={{ opacity: 1, scale: 1, y: 0, rotate: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 14 }}
              transition={{ type: 'spring', stiffness: 380, damping: 24 }}
              className="window-inside-hero-bg relative w-full max-w-md rounded-[30px] p-6 sm:p-7 border-2 text-center"
              style={{
                borderColor: 'var(--accent-tangerine)',
                boxShadow:
                  '0 1px 0 rgba(255,255,255,0.14) inset, 0 32px 72px -14px rgba(0,0,0,0.88), 0 0 46px -8px var(--accent-tangerine-glow)',
              }}
            >
              <button
                type="button"
                onClick={() => setRandomOpen(false)}
                aria-label="Close Random Pick Modal"
                className="absolute top-4 right-4 btn-3d btn-3d-surface w-9 h-9 !p-0"
              >
                <X size={17} />
              </button>

              <p className="font-mono-num text-[11px] font-bold tracking-[0.2em] text-[var(--accent-tangerine-text)]">
                Your Today&rsquo;s Pick
              </p>

              <div className="mt-4 mx-auto w-44 sm:w-48 aspect-[2/3] rounded-2xl overflow-hidden border-[3px] border-[var(--accent-lime)] shadow-[0_18px_38px_rgba(0,0,0,0.72),0_0_32px_-8px_var(--accent-lime-glow)]">
                <PosterArtwork
                  posterPath={pickedItem.poster_path}
                  title={pickedItem.title}
                  mediaType={pickedItem.media_type}
                  size="w500"
                  className="w-full h-full"
                />
              </div>

              <h2
                id="random-pick-title"
                className="mt-5 font-display font-black text-xl sm:text-2xl leading-snug text-[var(--ink-primary)]"
              >
                {pickedItem.title}
              </h2>

              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 font-mono-num text-[11px]">
                <span
                  className="ink-sharp px-2 py-0.5 rounded-md border border-[#0c0f0e] font-bold"
                  style={{
                    backgroundColor:
                      pickedItem.media_type === 'tv'
                        ? 'var(--accent-aqua)'
                        : 'var(--accent-tangerine)',
                    color: '#0c0f0e',
                  }}
                >
                  {pickedItem.media_type === 'tv' ? 'TV Series' : 'Movie'}
                </span>
                <span className="text-[var(--ink-secondary)] font-bold">
                  {formatReleaseYear(pickedItem.release_date)}
                </span>
                {isRankedPlaylist && (
                  <span className="text-[var(--accent-gold-text)] font-bold">
                    Rank #{padRank(pickedItem.rank)}
                  </span>
                )}
              </div>

              <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                {playlist.items.length > 1 && (
                  <button
                    type="button"
                    onClick={handlePickRandom}
                    className="btn-3d btn-3d-tangerine w-full sm:w-auto px-5 py-2.5 text-xs tracking-wider"
                  >
                    <Shuffle size={14} strokeWidth={2.7} />
                    Pick Again
                  </button>
                )}

                <button
                  type="button"
                  disabled={Boolean(busyWatchedKeys[`${pickedItem.media_type}:${pickedItem.tmdb_id}`])}
                  onClick={() => void handleToggleWatched(pickedItem)}
                  className={`btn-3d w-full sm:w-auto px-4 py-2.5 text-xs tracking-wider ${
                    pickedItem.watched ? 'btn-3d-lime' : 'btn-3d-surface'
                  }`}
                >
                  {pickedItem.watched ? (
                    <CheckCircle2 size={14} strokeWidth={2.7} />
                  ) : (
                    <Circle size={14} strokeWidth={2.4} />
                  )}
                  {busyWatchedKeys[`${pickedItem.media_type}:${pickedItem.tmdb_id}`]
                    ? 'Syncing...'
                    : pickedItem.watched
                      ? 'Watched'
                      : 'Mark Watched'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modals */}
      <AddTitleModal
        open={addOpen}
        playlistId={playlist.id}
        playlistName={playlist.name}
        onClose={() => setAddOpen(false)}
      />

      <PlaylistFormModal
        open={editOpen}
        mode="edit"
        initialPlaylist={playlist}
        onSubmit={handleEditSubmit}
        onClose={() => setEditOpen(false)}
      />

      <ConfirmModal
        open={deleteOpen}
        title={`Delete "${playlist.name}"?`}
        description="This Permanently Removes This Watchlist And All Titles Inside It."
        confirmLabel="Delete Watchlist"
        tone="danger"
        loading={deletingPlaylist}
        onConfirm={() => void handleConfirmDeletePlaylist()}
        onCancel={() => setDeleteOpen(false)}
      />

      <ConfirmModal
        open={Boolean(itemToRemove)}
        title={`Remove "${itemToRemove?.title ?? ''}"?`}
        description={
          itemToRemove?.media_type === 'tv'
            ? isRankedPlaylist
              ? 'This Removes The Series From This Watchlist, Shifts The Remaining Ranks, And Marks All Its Episodes And Seasons Unwatched.'
              : 'This Removes The Series From This Watchlist And Marks All Its Episodes And Seasons Unwatched.'
            : isRankedPlaylist
              ? 'This Removes The Title From This Watchlist And Shifts The Remaining Ranks.'
              : 'This Removes The Title From This Watchlist.'
        }
        confirmLabel="Remove Title"
        tone="danger"
        loading={removingItem}
        onConfirm={() => void handleConfirmRemoveItem()}
        onCancel={() => setItemToRemove(null)}
      />

      {trackingSeries && (
        <EpisodeTrackerModal
          open={Boolean(trackingSeries)}
          seriesId={trackingSeries.tmdb_id}
          seriesTitle={trackingSeries.title}
          seriesPosterPath={trackingSeries.poster_path}
          isMarkedCompletedInPlaylist={trackingSeries.watched}
          onMarkSeriesCompleted={() => {
            if (!trackingSeries.watched) {
              void setMediaWatchedGlobal(trackingSeries.tmdb_id, 'tv', true);
              void upsertMediaLog({
                tmdb_id: trackingSeries.tmdb_id,
                media_type: 'tv',
                title: trackingSeries.title,
                poster_path: trackingSeries.poster_path,
                release_date: trackingSeries.release_date,
                watched_on: getMediaLog(trackingSeries.tmdb_id, 'tv')?.watched_on || getTodayIstIso(),
              });
              setTrackingSeries((prev) => (prev ? { ...prev, watched: true } : null));
            }
          }}
          onSyncSeriesWatched={(watched) => {
            const target = trackingSeries;
            void setMediaWatchedGlobal(target.tmdb_id, 'tv', watched);
            if (watched) {
              void upsertMediaLog({
                tmdb_id: target.tmdb_id,
                media_type: 'tv',
                title: target.title,
                poster_path: target.poster_path,
                release_date: target.release_date,
                watched_on: getMediaLog(target.tmdb_id, 'tv')?.watched_on || getTodayIstIso(),
              });
            } else {
              void removeMediaWatchedDate(target.tmdb_id, 'tv');
            }
            setTrackingSeries((prev) => (prev ? { ...prev, watched } : null));
          }}
          onClose={handleCloseTracker}
        />
      )}
    </div>
  );
};
