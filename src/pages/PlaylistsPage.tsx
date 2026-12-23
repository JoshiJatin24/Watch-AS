import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import { usePreferences } from '../context/PreferencesContext';
import { pickNextAccent } from '../lib/accents';
import { copyTextToClipboard, formatPlaylistForCopy } from '../lib/format';
import type { AccentKey, PlaylistWithItems } from '../types';
import { PlaylistCollageCard } from '../components/PlaylistCollageCard';
import { PlaylistFormModal } from '../components/PlaylistFormModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { CinemaLoader } from '../components/CinemaLoader';

export const PlaylistsPage: React.FC = () => {
  const navigate = useNavigate();
  const { playlists, loading, error, refreshPlaylists, createPlaylist, updatePlaylist, deletePlaylist } =
    usePlaylists();
  const { pushToast } = usePreferences();

  const [createOpen, setCreateOpen] = useState(false);
  const [editingPlaylist, setEditingPlaylist] = useState<PlaylistWithItems | null>(null);
  const [deletingPlaylist, setDeletingPlaylist] = useState<PlaylistWithItems | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const stats = useMemo(() => {
    let totalMovies = 0;
    let totalSeries = 0;
    for (const pl of playlists) {
      for (const item of pl.items) {
        if (item.media_type === 'movie') totalMovies += 1;
        else totalSeries += 1;
      }
    }
    return { totalMovies, totalSeries };
  }, [playlists]);

  const handleCreate = async (values: {
    name: string;
    description: string;
    accent_key: AccentKey;
    is_ranked: boolean;
  }) => {
    const res = await createPlaylist(
      values.name,
      values.description,
      values.accent_key,
      values.is_ranked
    );
    return { error: res.error };
  };

  const handleEdit = async (values: {
    name: string;
    description: string;
    accent_key: AccentKey;
    is_ranked: boolean;
  }) => {
    if (!editingPlaylist) return { error: 'No Playlist Selected.' };
    const res = await updatePlaylist(editingPlaylist.id, values);
    return { error: res.error };
  };

  const handleConfirmDelete = async () => {
    if (!deletingPlaylist) return;
    setDeletingBusy(true);
    const name = deletingPlaylist.name;
    const res = await deletePlaylist(deletingPlaylist.id);
    setDeletingBusy(false);
    setDeletingPlaylist(null);
    if (res.error) {
      pushToast({ title: 'Delete failed', description: res.error, tone: 'error' });
    } else {
      pushToast({ title: `Deleted "${name}"`, tone: 'tangerine' });
    }
  };

  const handleCopy = async (playlist: PlaylistWithItems) => {
    const text = formatPlaylistForCopy(playlist);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      pushToast({ title: `Copied "${playlist.name}"`, tone: 'lime' });
    } else {
      pushToast({ title: 'Could Not Copy Playlist', tone: 'error' });
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-10 sm:pt-14 pb-16 space-y-10 sm:space-y-12">
      {/* Bold editorial playlist hero header — consistent subtle-blurred Playlist background */}
      <section
        className="window-playlist-hero-bg relative rounded-[32px] border-2 border-[#c8ff2e]/55 p-6 sm:p-10 overflow-hidden transition-[border-color,transform] duration-200 hover:border-[#c8ff2e] hover:-translate-y-0.5"
        style={{
          boxShadow:
            '0 1px 0 rgba(255,255,255,0.12) inset, 0 26px 56px -18px rgba(0,0,0,0.84), 0 6px 0 0 #090c0b, 0 0 40px -16px var(--accent-lime-glow)',
        }}
      >
        <div className="playlist-bg-layer" aria-hidden="true">
          <div className="playlist-window-bg-img" />
          <div className="playlist-window-bg-scrim" />
        </div>
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-7">
          <div className="space-y-3 max-w-2xl">
            <p className="font-mono-num text-[11px] font-bold tracking-[0.2em] text-[#c8ff2e]">
              Curated Vault / Your Sleeves
            </p>
            <h1 className="font-display font-black text-4xl sm:text-5xl lg:text-6xl tracking-[-0.045em] leading-[1.02] text-[#f6f2e8] headline-extrude">
              Playlists
            </h1>

            {/* Compact stat strip (Ranked label intentionally removed) */}
            <div className="pt-2 flex flex-wrap items-center gap-3 font-mono-num text-xs">
              <span className="px-3.5 py-1.5 rounded-xl border-2 border-[#465e58] bg-[#0e1514]/90 text-[#f6f2e8]">
                <strong>{playlists.length}</strong>{' '}
                {playlists.length === 1 ? 'Playlist' : 'Playlists'}
              </span>
              <span className="px-3.5 py-1.5 rounded-xl border-2 border-[#ff5a26]/55 bg-[#151110]/90 text-[#ff875e]">
                <strong>{stats.totalMovies}</strong> Movies
              </span>
              <span className="px-3.5 py-1.5 rounded-xl border-2 border-[#20e6d2]/55 bg-[#0e1616]/90 text-[#20e6d2]">
                <strong>{stats.totalSeries}</strong> Series
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="btn-3d btn-3d-lime px-6 py-4 text-xs sm:text-sm tracking-[0.04em] shrink-0 self-start lg:self-end"
          >
            <Plus size={18} strokeWidth={3} />
            Create Playlist
          </button>
        </div>
      </section>

      {/* Error state */}
      {error && (
        <div
          role="alert"
          className="rounded-3xl border-2 border-[#e63946] bg-[#e63946]/12 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div>
            <p className="font-display font-bold text-base text-[var(--ink-primary)]">
              Could Not Load Your Playlists
            </p>
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => void refreshPlaylists()}
            className="btn-3d btn-3d-surface px-4 py-2 text-xs uppercase shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <div className="panel-3d rounded-[28px] py-12">
          <CinemaLoader label="Loading your sleeves" />
        </div>
      )}

      {/* Creative Empty State — REEL 01 completely removed, Inside spotlight artwork */}
      {!loading && !error && playlists.length === 0 && (
        <section
          aria-label="No Playlists Yet"
          className="window-inside-empty-bg rounded-[32px] border-2 border-[#ff5a26]/55 p-10 sm:p-16 text-center space-y-6"
          style={{
            boxShadow:
              '0 1px 0 rgba(255,255,255,0.12) inset, 0 26px 58px -18px rgba(0,0,0,0.85), 0 6px 0 0 #090c0b, 0 0 42px -16px var(--accent-tangerine-glow)',
          }}
        >
          {/* Layered glowing empty sleeve stack graphic (no REEL 01 text) */}
          <div aria-hidden="true" className="relative mx-auto w-44 h-36 flex items-center justify-center">
            <div className="absolute w-24 h-32 rounded-2xl border-2 border-[#ff5a26] bg-[#160e0e]/85 -rotate-12 -translate-x-8 shadow-[0_12px_28px_rgba(0,0,0,0.65)]" />
            <div className="absolute w-24 h-32 rounded-2xl border-2 border-[#20e6d2] bg-[#0d1616]/85 rotate-12 translate-x-8 shadow-[0_12px_28px_rgba(0,0,0,0.65)]" />
            <div
              className="relative w-24 h-32 rounded-2xl border-2 border-[#0c0f0e] flex items-center justify-center"
              style={{
                backgroundColor: 'var(--accent-lime)',
                color: '#0c0f0e',
                boxShadow: '0 6px 0 0 var(--accent-lime-rim), 0 0 36px -4px var(--accent-lime-glow)',
              }}
            >
              <Plus size={44} strokeWidth={3.2} />
            </div>
          </div>

          <div className="space-y-2.5 max-w-md mx-auto">
            <h2 className="font-display font-black text-2xl sm:text-3xl tracking-[-0.03em] text-[#f6f2e8] headline-extrude">
              Your Shelf Is Empty
            </h2>
            <p className="text-sm text-[#dbe3de] leading-relaxed">
              Start Your First Playlist For Top Movies, Comfort Rewatches, Or Weekend TV
              Binges. Pick Any Title And Organize It Your Way.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn-3d btn-3d-lime px-6 py-3.5 text-xs tracking-wider"
            >
              <Plus size={16} strokeWidth={3} />
              Create Playlist
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="btn-3d btn-3d-aqua px-5 py-3.5 text-xs tracking-wider"
            >
              Browse Top Picks
            </button>
          </div>
        </section>
      )}

      {/* Playlist Sleeve Grid */}
      {!loading && playlists.length > 0 && (
        <section
          aria-label="Playlist collection"
          className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3"
        >
          {playlists.map((playlist, idx) => (
            <PlaylistCollageCard
              key={playlist.id}
              playlist={playlist}
              index={idx}
              onCopy={(pl) => void handleCopy(pl)}
              onEdit={(pl) => setEditingPlaylist(pl)}
              onDelete={(pl) => setDeletingPlaylist(pl)}
            />
          ))}
        </section>
      )}

      {/* Create Playlist Modal */}
      <PlaylistFormModal
        open={createOpen}
        mode="create"
        defaultAccent={pickNextAccent(playlists.length)}
        onSubmit={handleCreate}
        onClose={() => setCreateOpen(false)}
      />

      {/* Edit Playlist Modal */}
      <PlaylistFormModal
        open={Boolean(editingPlaylist)}
        mode="edit"
        initialPlaylist={editingPlaylist}
        onSubmit={handleEdit}
        onClose={() => setEditingPlaylist(null)}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deletingPlaylist)}
        title={`Delete "${deletingPlaylist?.name ?? ''}"?`}
        description="This permanently removes the playlist and all ranked entries inside it. This cannot be undone."
        confirmLabel="Delete Playlist"
        tone="danger"
        loading={deletingBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeletingPlaylist(null)}
      />
    </div>
  );
};
