import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  AccentKey,
  Playlist,
  PlaylistItem,
  PlaylistWithItems,
  TmdbMediaItem,
} from '../types';
import { supabase } from '../lib/supabase';
import { pickNextAccent } from '../lib/accents';
import { useAuth } from './AuthContext';
import { usePreferences } from './PreferencesContext';

interface ActionResult<T = undefined> {
  data?: T;
  error: string | null;
}

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    Boolean(
      err.message &&
        /could not find the '.*' column|column .* does not exist/i.test(err.message)
    )
  );
}

/**
 * Extracts real error details from Supabase PostgrestError plain objects
 * (which are NOT `instanceof Error`).
 */
function formatSupabaseError(err: unknown, fallback: string): string {
  if (!err) return fallback;
  const obj = err as { code?: string; message?: string; details?: string; hint?: string };
  const code = obj.code ? String(obj.code) : '';
  const msg = obj.message ? String(obj.message) : '';

  if (code === '42501') {
    return `Database Permission Denied (42501): ${msg || 'Authenticated Role Lacks Privileges.'} Run supabase/migrations/002_fix_grants.sql In Your Supabase SQL Editor.`;
  }
  if (code === '42P01') {
    return `Database Table Missing (42P01): Run supabase/migrations/001_initial_schema.sql In Your Supabase SQL Editor.`;
  }
  if (code === '42703' || code === 'PGRST204') {
    return `Database Column Missing (${code}): ${msg} Run supabase/migrations/003_ranked_and_watched.sql In Your Supabase SQL Editor.`;
  }
  if (code === '23505') {
    return 'This Title Is Already In That Watchlist.';
  }
  if (msg) {
    return code ? `${msg} (${code})` : msg;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

interface PlaylistContextValue {
  playlists: PlaylistWithItems[];
  loading: boolean;
  hydrated: boolean;
  error: string | null;
  refreshPlaylists: () => Promise<void>;
  createPlaylist: (
    name: string,
    description: string,
    accentKey?: AccentKey,
    isRanked?: boolean
  ) => Promise<ActionResult<PlaylistWithItems>>;
  updatePlaylist: (
    id: string,
    updates: { name: string; description: string; accent_key?: AccentKey; is_ranked?: boolean }
  ) => Promise<ActionResult>;
  deletePlaylist: (id: string) => Promise<ActionResult>;
  addItemToPlaylist: (
    playlistId: string,
    media: TmdbMediaItem
  ) => Promise<ActionResult<PlaylistItem>>;
  removeItemFromPlaylist: (playlistId: string, itemId: string) => Promise<ActionResult>;
  toggleItemWatched: (
    playlistId: string,
    itemId: string,
    watched: boolean
  ) => Promise<ActionResult>;
  setMediaWatchedGlobal: (
    tmdbId: number,
    mediaType: 'movie' | 'tv',
    watched: boolean
  ) => Promise<ActionResult>;
  reorderPlaylistItems: (
    playlistId: string,
    orderedItemIds: string[]
  ) => Promise<ActionResult>;
  getPlaylistById: (id: string) => PlaylistWithItems | undefined;
  isMediaInPlaylist: (
    playlistId: string,
    tmdbId: number,
    mediaType: 'movie' | 'tv'
  ) => boolean;
}

const PlaylistContext = createContext<PlaylistContextValue | null>(null);

export const PlaylistProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const { recordLastUpdated } = usePreferences();
  const [playlists, setPlaylists] = useState<PlaylistWithItems[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hydrated = Boolean(userId && loadedUserId === userId);

  const refreshPlaylists = useCallback(async () => {
    if (!supabase || !userId) {
      setPlaylists([]);
      setLoadedUserId(null);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      let playlistRows: unknown[] | null = null;
      const withRanked = await supabase
        .from('playlists')
        .select('id, user_id, name, description, accent_key, is_ranked, created_at, updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false });

      if (isMissingColumnError(withRanked.error)) {
        // Backwards compatibility when migration 003 hasn't been executed yet
        const legacy = await supabase
          .from('playlists')
          .select('id, user_id, name, description, accent_key, created_at, updated_at')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false });
        if (legacy.error) throw legacy.error;
        playlistRows = legacy.data;
      } else if (withRanked.error) {
        throw withRanked.error;
      } else {
        playlistRows = withRanked.data;
      }

      const typedPlaylists = (playlistRows || []).map((row) => ({
        ...(row as Playlist),
        is_ranked:
          typeof (row as Playlist).is_ranked === 'boolean' ? (row as Playlist).is_ranked : true,
      }));

      if (typedPlaylists.length === 0) {
        setPlaylists([]);
        setLoadedUserId(userId);
        recordLastUpdated();
        setLoading(false);
        return;
      }

      const ids = typedPlaylists.map((p) => p.id);
      const fetchAllPlaylistItems = async (columns: string) => {
        const allItems: unknown[] = [];
        const pageSize = 500;
        let from = 0;
        let totalCount: number | null = null;
        while (true) {
          const { data, error: pageErr, count } = await supabase!
            .from('playlist_items')
            .select(columns, from === 0 ? { count: 'exact' } : undefined)
            .in('playlist_id', ids)
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);
          if (pageErr) return { data: null, error: pageErr };
          if (from === 0 && typeof count === 'number') totalCount = count;
          const batch = data || [];
          allItems.push(...batch);
          if (batch.length === 0) break;
          if (totalCount !== null && allItems.length >= totalCount) break;
          if (totalCount === null && batch.length < pageSize) break;
          from += batch.length;
        }
        return { data: allItems, error: null };
      };

      let itemRows: unknown[] | null = null;
      const withWatched = await fetchAllPlaylistItems(
        'id, playlist_id, tmdb_id, media_type, title, poster_path, release_date, rank, watched, added_at'
      );

      if (isMissingColumnError(withWatched.error)) {
        const legacyItems = await fetchAllPlaylistItems(
          'id, playlist_id, tmdb_id, media_type, title, poster_path, release_date, rank, added_at'
        );
        if (legacyItems.error) throw legacyItems.error;
        itemRows = legacyItems.data;
      } else if (withWatched.error) {
        throw withWatched.error;
      } else {
        itemRows = withWatched.data;
      }

      const itemsByPlaylist = new Map<string, PlaylistItem[]>();
      for (const rawItem of (itemRows || []) as PlaylistItem[]) {
        const item: PlaylistItem = {
          ...rawItem,
          watched: Boolean(rawItem.watched),
        };
        const list = itemsByPlaylist.get(item.playlist_id) || [];
        list.push(item);
        itemsByPlaylist.set(item.playlist_id, list);
      }

      const combined: PlaylistWithItems[] = typedPlaylists.map((p) => ({
        ...p,
        items: (itemsByPlaylist.get(p.id) || []).sort((a, b) => a.rank - b.rank),
      }));

      setPlaylists(combined);
      setLoadedUserId(userId);
      recordLastUpdated();
    } catch (err) {
      console.error('[WATCH AS][Playlists] Load Failed:', err);
      setLoadedUserId(userId);
      setError(
        formatSupabaseError(
          err,
          'Could Not Load Watchlists From Supabase. Check Your Migration And RLS Policies.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [userId, recordLastUpdated]);

  useEffect(() => {
    void refreshPlaylists();
  }, [refreshPlaylists]);

  const createPlaylist = useCallback(
    async (
      name: string,
      description: string,
      accentKey?: AccentKey,
      isRanked = true
    ): Promise<ActionResult<PlaylistWithItems>> => {
      if (!supabase) {
        return { error: 'Supabase Client Is Not Configured.' };
      }

      // Always verify active Supabase session directly before inserting
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      if (sessionErr) {
        return { error: formatSupabaseError(sessionErr, 'Unable To Verify Your Login Session.') };
      }
      const activeUser = sessionData.session?.user ?? user;
      if (!activeUser) {
        return { error: 'You Must Be Signed In To Create A Watchlist.' };
      }

      const cleanName = name.trim();
      const cleanDesc = description.trim();
      if (!cleanName) {
        return { error: 'Please Enter A Watchlist Name.' };
      }
      if (cleanName.length > 80) {
        return { error: 'Watchlist Name Must Be 80 Characters Or Fewer.' };
      }
      if (cleanDesc.length > 400) {
        return { error: 'Description Must Be 400 Characters Or Fewer.' };
      }

      const chosenAccent = accentKey || pickNextAccent(playlists.length);

      try {
        let data: unknown = null;
        const attempt = await supabase
          .from('playlists')
          .insert({
            user_id: activeUser.id,
            name: cleanName,
            description: cleanDesc,
            accent_key: chosenAccent,
            is_ranked: isRanked,
          })
          .select('id, user_id, name, description, accent_key, is_ranked, created_at, updated_at')
          .single();

        if (isMissingColumnError(attempt.error)) {
          if (!isRanked) {
            throw attempt.error;
          }
          const legacyInsert = await supabase
            .from('playlists')
            .insert({
              user_id: activeUser.id,
              name: cleanName,
              description: cleanDesc,
              accent_key: chosenAccent,
            })
            .select('id, user_id, name, description, accent_key, created_at, updated_at')
            .single();
          if (legacyInsert.error) throw legacyInsert.error;
          data = legacyInsert.data;
        } else if (attempt.error) {
          throw attempt.error;
        } else {
          data = attempt.data;
        }

        const created: PlaylistWithItems = {
          ...(data as Playlist),
          is_ranked:
            typeof (data as Playlist).is_ranked === 'boolean'
              ? (data as Playlist).is_ranked
              : true,
          items: [],
        };
        setPlaylists((prev) => [created, ...prev]);
        setError(null);
        recordLastUpdated(created.updated_at);
        return { data: created, error: null };
      } catch (err) {
        console.error('[WATCH AS][Playlists] Create Failed:', err);
        return {
          error: formatSupabaseError(err, 'Unable To Create Watchlist. Please Try Again.'),
        };
      }
    },
    [user, playlists.length, recordLastUpdated]
  );

  const updatePlaylist = useCallback(
    async (
      id: string,
      updates: { name: string; description: string; accent_key?: AccentKey; is_ranked?: boolean }
    ): Promise<ActionResult> => {
      if (!supabase || !user) {
        return { error: 'You Must Be Signed In To Update A Watchlist.' };
      }

      const cleanName = updates.name.trim();
      if (!cleanName) {
        return { error: 'Watchlist Name Cannot Be Empty.' };
      }

      try {
        const payload: Record<string, string | boolean> = {
          name: cleanName,
          description: updates.description.trim(),
        };
        if (updates.accent_key) {
          payload.accent_key = updates.accent_key;
        }
        if (typeof updates.is_ranked === 'boolean') {
          payload.is_ranked = updates.is_ranked;
        }

        let data: unknown = null;
        const attempt = await supabase
          .from('playlists')
          .update(payload)
          .eq('id', id)
          .eq('user_id', user.id)
          .select('id, user_id, name, description, accent_key, is_ranked, created_at, updated_at')
          .single();

        if (isMissingColumnError(attempt.error)) {
          if (updates.is_ranked === false) {
            throw attempt.error;
          }
          const legacyPayload: Record<string, string> = {
            name: cleanName,
            description: updates.description.trim(),
          };
          if (updates.accent_key) {
            legacyPayload.accent_key = updates.accent_key;
          }
          const legacyUpdate = await supabase
            .from('playlists')
            .update(legacyPayload)
            .eq('id', id)
            .eq('user_id', user.id)
            .select('id, user_id, name, description, accent_key, created_at, updated_at')
            .single();
          if (legacyUpdate.error) throw legacyUpdate.error;
          data = legacyUpdate.data;
        } else if (attempt.error) {
          throw attempt.error;
        } else {
          data = attempt.data;
        }

        const updatedRow = data as Playlist;
        setPlaylists((prev) =>
          prev.map((p) =>
            p.id === id
              ? {
                  ...p,
                  ...updatedRow,
                  is_ranked:
                    typeof updatedRow.is_ranked === 'boolean'
                      ? updatedRow.is_ranked
                      : p.is_ranked,
                }
              : p
          )
        );
        recordLastUpdated(updatedRow.updated_at);
        return { error: null };
      } catch (err) {
        console.error('[WATCH AS][Playlists] Update Failed:', err);
        return {
          error: formatSupabaseError(err, 'Unable To Update Watchlist.'),
        };
      }
    },
    [user, recordLastUpdated]
  );

  const deletePlaylist = useCallback(
    async (id: string): Promise<ActionResult> => {
      if (!supabase || !user) {
        return { error: 'You Must Be Signed In To Delete A Watchlist.' };
      }

      try {
        const { error: delErr } = await supabase
          .from('playlists')
          .delete()
          .eq('id', id)
          .eq('user_id', user.id);

        if (delErr) throw delErr;

        setPlaylists((prev) => prev.filter((p) => p.id !== id));
        recordLastUpdated();
        return { error: null };
      } catch (err) {
        console.error('[WATCH AS][Playlists] Delete Failed:', err);
        return {
          error: formatSupabaseError(err, 'Unable To Delete Watchlist.'),
        };
      }
    },
    [user, recordLastUpdated]
  );

  const isMediaInPlaylist = useCallback(
    (playlistId: string, tmdbId: number, mediaType: 'movie' | 'tv'): boolean => {
      const playlist = playlists.find((p) => p.id === playlistId);
      if (!playlist) return false;
      return playlist.items.some(
        (item) => item.tmdb_id === tmdbId && item.media_type === mediaType
      );
    },
    [playlists]
  );

  const addItemToPlaylist = useCallback(
    async (
      playlistId: string,
      media: TmdbMediaItem
    ): Promise<ActionResult<PlaylistItem>> => {
      if (!supabase || !user) {
        return { error: 'You Must Be Signed In To Add Titles.' };
      }

      const target = playlists.find((p) => p.id === playlistId);
      if (!target) {
        return { error: 'Watchlist Not Found.' };
      }

      const exists = target.items.some(
        (item) => item.tmdb_id === media.id && item.media_type === media.media_type
      );
      if (exists) {
        return { error: `"${media.title}" Is Already In "${target.name}".` };
      }

      const nextRank =
        target.items.length > 0
          ? Math.max(...target.items.map((i) => i.rank)) + 1
          : 1;

      try {
        let data: unknown = null;
        const attempt = await supabase
          .from('playlist_items')
          .insert({
            playlist_id: playlistId,
            tmdb_id: media.id,
            media_type: media.media_type,
            title: media.title,
            poster_path: media.poster_path,
            release_date: media.release_date,
            rank: nextRank,
            watched: false,
          })
          .select(
            'id, playlist_id, tmdb_id, media_type, title, poster_path, release_date, rank, watched, added_at'
          )
          .single();

        if (isMissingColumnError(attempt.error)) {
          const legacyItem = await supabase
            .from('playlist_items')
            .insert({
              playlist_id: playlistId,
              tmdb_id: media.id,
              media_type: media.media_type,
              title: media.title,
              poster_path: media.poster_path,
              release_date: media.release_date,
              rank: nextRank,
            })
            .select(
              'id, playlist_id, tmdb_id, media_type, title, poster_path, release_date, rank, added_at'
            )
            .single();
          if (legacyItem.error) {
            if (legacyItem.error.code === '23505') {
              return { error: `"${media.title}" Is Already In "${target.name}".` };
            }
            throw legacyItem.error;
          }
          data = legacyItem.data;
        } else if (attempt.error) {
          if (attempt.error.code === '23505') {
            return { error: `"${media.title}" Is Already In "${target.name}".` };
          }
          throw attempt.error;
        } else {
          data = attempt.data;
        }

        const inserted: PlaylistItem = {
          ...(data as PlaylistItem),
          watched: Boolean((data as PlaylistItem).watched),
        };
        const now = new Date().toISOString();
        setPlaylists((prev) =>
          prev.map((p) =>
            p.id === playlistId
              ? {
                  ...p,
                  updated_at: now,
                  items: [...p.items, inserted].sort((a, b) => a.rank - b.rank),
                }
              : p
          )
        );
        recordLastUpdated(now);
        return { data: inserted, error: null };
      } catch (err) {
        console.error('[WATCH AS][Playlists] Add Item Failed:', err);
        return {
          error: formatSupabaseError(err, 'Unable To Add Title To Watchlist.'),
        };
      }
    },
    [user, playlists, recordLastUpdated]
  );

  const removeItemFromPlaylist = useCallback(
    async (playlistId: string, itemId: string): Promise<ActionResult> => {
      if (!supabase || !user) {
        return { error: 'You Must Be Signed In To Remove Titles.' };
      }

      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return { error: 'Watchlist Not Found.' };

      const remaining = target.items
        .filter((item) => item.id !== itemId)
        .sort((a, b) => a.rank - b.rank);

      try {
        const { error: delErr } = await supabase
          .from('playlist_items')
          .delete()
          .eq('id', itemId)
          .eq('playlist_id', playlistId);

        if (delErr) throw delErr;

        const reRanked = remaining.map((item, idx) => ({ ...item, rank: idx + 1 }));
        const now = new Date().toISOString();
        setPlaylists((prev) =>
          prev.map((p) =>
            p.id === playlistId ? { ...p, updated_at: now, items: reRanked } : p
          )
        );

        if (reRanked.length > 0) {
          const orderedIds = reRanked.map((i) => i.id);
          const { error: rpcErr } = await supabase.rpc('reorder_playlist_items', {
            p_playlist_id: playlistId,
            p_item_ids: orderedIds,
          });
          if (rpcErr) {
            await Promise.all(
              reRanked.map((item) =>
                supabase!
                  .from('playlist_items')
                  .update({ rank: item.rank })
                  .eq('id', item.id)
                  .eq('playlist_id', playlistId)
              )
            );
          }
        }

        recordLastUpdated(now);
        return { error: null };
      } catch (err) {
        console.error('[WATCH AS][Playlists] Remove Item Failed:', err);
        await refreshPlaylists();
        return {
          error: formatSupabaseError(err, 'Unable To Remove Title.'),
        };
      }
    },
    [user, playlists, refreshPlaylists, recordLastUpdated]
  );

  const toggleItemWatched = useCallback(
    async (
      playlistId: string,
      itemId: string,
      watched: boolean
    ): Promise<ActionResult> => {
      if (!supabase || !user) {
        return { error: 'You Must Be Signed In To Update Watched Status.' };
      }

      const previousPlaylists = playlists;
      const now = new Date().toISOString();

      // Optimistic update strictly scoped to this single item row in this playlist
      setPlaylists((prev) =>
        prev.map((p) =>
          p.id === playlistId
            ? {
                ...p,
                updated_at: now,
                items: p.items.map((item) =>
                  item.id === itemId ? { ...item, watched } : item
                ),
              }
            : p
        )
      );

      try {
        const { error: updErr } = await supabase
          .from('playlist_items')
          .update({ watched })
          .eq('id', itemId)
          .eq('playlist_id', playlistId);

        if (updErr) throw updErr;

        recordLastUpdated(now);
        return { error: null };
      } catch (err) {
        console.error('[WATCH AS][Playlists] Watched Toggle Failed:', err);
        setPlaylists(previousPlaylists);
        return {
          error: formatSupabaseError(
            err,
            'Could Not Save Watched Status. Please Try Again.'
          ),
        };
      }
    },
    [user, playlists, recordLastUpdated]
  );

  const setMediaWatchedGlobal = useCallback(
    async (
      tmdbId: number,
      mediaType: 'movie' | 'tv',
      watched: boolean
    ): Promise<ActionResult> => {
      if (!supabase || !user) {
        return { error: 'You Must Be Signed In To Update Watched Status.' };
      }

      const previousPlaylists = playlists;
      const matchingItems: Array<{ playlistId: string; itemId: string }> = [];
      for (const pl of playlists) {
        for (const it of pl.items) {
          if (it.tmdb_id === tmdbId && it.media_type === mediaType) {
            matchingItems.push({ playlistId: pl.id, itemId: it.id });
          }
        }
      }

      if (matchingItems.length === 0) {
        return { error: null };
      }

      const now = new Date().toISOString();
      const affectedPlaylists = new Set(matchingItems.map((m) => m.playlistId));

      // Optimistic update across ALL playlists containing this title
      setPlaylists((prev) =>
        prev.map((p) =>
          affectedPlaylists.has(p.id)
            ? {
                ...p,
                updated_at: now,
                items: p.items.map((item) =>
                  item.tmdb_id === tmdbId && item.media_type === mediaType
                    ? { ...item, watched }
                    : item
                ),
              }
            : p
        )
      );

      try {
        const results = await Promise.all(
          Array.from(affectedPlaylists).map((plId) =>
            supabase!
              .from('playlist_items')
              .update({ watched })
              .eq('playlist_id', plId)
              .eq('tmdb_id', tmdbId)
              .eq('media_type', mediaType)
          )
        );
        const firstErr = results.find((r) => r.error)?.error;
        if (firstErr) throw firstErr;

        recordLastUpdated(now);
        return { error: null };
      } catch (err) {
        console.error('[WATCH AS][Playlists] Global Watched Toggle Failed:', err);
        setPlaylists(previousPlaylists);
        return {
          error: formatSupabaseError(
            err,
            'Could Not Save Watched Status. Please Try Again.'
          ),
        };
      }
    },
    [user, playlists, recordLastUpdated]
  );

  const reorderPlaylistItems = useCallback(
    async (playlistId: string, orderedItemIds: string[]): Promise<ActionResult> => {
      if (!supabase || !user) {
        return { error: 'You Must Be Signed In To Reorder Titles.' };
      }

      const previousPlaylists = playlists;
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return { error: 'Watchlist Not Found.' };

      const itemMap = new Map(target.items.map((item) => [item.id, item]));
      const nextItems: PlaylistItem[] = [];
      orderedItemIds.forEach((id, index) => {
        const found = itemMap.get(id);
        if (found) {
          nextItems.push({ ...found, rank: index + 1 });
        }
      });

      const now = new Date().toISOString();
      setPlaylists((prev) =>
        prev.map((p) =>
          p.id === playlistId ? { ...p, updated_at: now, items: nextItems } : p
        )
      );

      try {
        const { error: rpcErr } = await supabase.rpc('reorder_playlist_items', {
          p_playlist_id: playlistId,
          p_item_ids: orderedItemIds,
        });

        if (rpcErr) {
          const results = await Promise.all(
            nextItems.map((item) =>
              supabase!
                .from('playlist_items')
                .update({ rank: item.rank })
                .eq('id', item.id)
                .eq('playlist_id', playlistId)
            )
          );
          const firstErr = results.find((r) => r.error)?.error;
          if (firstErr) throw firstErr;
        }

        recordLastUpdated(now);
        return { error: null };
      } catch (err) {
        console.error('[WATCH AS][Playlists] Reorder Failed:', err);
        setPlaylists(previousPlaylists);
        return {
          error: formatSupabaseError(
            err,
            'Could Not Save The New Ranking Order. Reverted.'
          ),
        };
      }
    },
    [user, playlists, recordLastUpdated]
  );

  const getPlaylistById = useCallback(
    (id: string) => playlists.find((p) => p.id === id),
    [playlists]
  );

  const value = useMemo<PlaylistContextValue>(
    () => ({
      playlists,
      loading,
      hydrated,
      error,
      refreshPlaylists,
      createPlaylist,
      updatePlaylist,
      deletePlaylist,
      addItemToPlaylist,
      removeItemFromPlaylist,
      toggleItemWatched,
      setMediaWatchedGlobal,
      reorderPlaylistItems,
      getPlaylistById,
      isMediaInPlaylist,
    }),
    [
      playlists,
      loading,
      hydrated,
      error,
      refreshPlaylists,
      createPlaylist,
      updatePlaylist,
      deletePlaylist,
      addItemToPlaylist,
      removeItemFromPlaylist,
      toggleItemWatched,
      setMediaWatchedGlobal,
      reorderPlaylistItems,
      getPlaylistById,
      isMediaInPlaylist,
    ]
  );

  return <PlaylistContext.Provider value={value}>{children}</PlaylistContext.Provider>;
};

export function usePlaylists(): PlaylistContextValue {
  const ctx = useContext(PlaylistContext);
  if (!ctx) {
    throw new Error('usePlaylists must be used within PlaylistProvider');
  }
  return ctx;
}
