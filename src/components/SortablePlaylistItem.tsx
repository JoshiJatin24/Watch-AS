import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  CalendarOff,
  CheckCircle2,
  Circle,
  GripVertical,
  Trash2,
  Tv,
} from 'lucide-react';
import type { PlaylistItem } from '../types';
import type { AccentToken } from '../lib/accents';
import { formatReleaseYear, formatShortDate, padRank } from '../lib/format';
import { PosterArtwork } from './PosterArtwork';

interface SortablePlaylistItemProps {
  item: PlaylistItem;
  index: number;
  totalCount: number;
  isRankedPlaylist: boolean;
  isRankMode: boolean;
  accent: AccentToken;
  excludedFromCalendar: boolean;
  trackedEpisodesCount: number;
  watchedOn: string | null;
  busyWatched?: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onToggleWatched: () => void;
  onChangeWatchedDate: (nextDate: string) => void;
  onToggleCalendarExclusion: () => void;
  onTrackEpisodes?: () => void;
  onRemove: () => void;
}

export const SortablePlaylistItem: React.FC<SortablePlaylistItemProps> = ({
  item,
  index,
  totalCount,
  isRankedPlaylist,
  isRankMode,
  accent,
  excludedFromCalendar,
  trackedEpisodesCount,
  watchedOn,
  busyWatched = false,
  onMoveUp,
  onMoveDown,
  onToggleWatched,
  onChangeWatchedDate,
  onToggleCalendarExclusion,
  onTrackEpisodes,
  onRemove,
}) => {
  const canDrag = isRankedPlaylist && isRankMode;

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.id,
    disabled: !canDrag,
  });

  const isTopRank = isRankedPlaylist && item.rank === 1;

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
    borderColor: item.watched
      ? 'var(--accent-lime)'
      : isTopRank
        ? 'var(--accent-gold)'
        : 'var(--border-crisp)',
    boxShadow: item.watched
      ? '0 1px 0 var(--bevel-top) inset, 0 5px 0 0 #0c0f0e, 0 0 26px -10px var(--accent-lime-glow)'
      : isTopRank
        ? '0 1px 0 var(--bevel-top) inset, 0 5px 0 0 #0c0f0e, 0 0 28px -10px var(--accent-gold-glow)'
        : '0 1px 0 var(--bevel-top) inset, 0 4px 0 0 #0c0f0e',
  };

  return (
    <article
      ref={setNodeRef}
      style={style}
      className="window-inside-item-bg print-playlist-item group relative rounded-2xl border-2 p-3 sm:p-4 flex flex-wrap sm:flex-nowrap items-center gap-3 sm:gap-5 transition-shadow duration-150"
    >
      {/* Drag handle (only for ranked playlists in Rank mode) */}
      {canDrag && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag To Reorder ${item.title}`}
          title="Drag To Reorder"
          className="surface-inset-textured no-print shrink-0 w-9 h-12 sm:h-16 rounded-xl border-2 border-[var(--border-crisp)] flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:border-[var(--accent-lime)] cursor-grab active:cursor-grabbing touch-none"
        >
          <GripVertical size={18} strokeWidth={2.5} />
        </button>
      )}

      {/* Rank badge (hidden completely on Unranked playlists) */}
      {isRankedPlaylist && (
        <div
          className="ink-sharp print-rank-badge shrink-0 w-12 h-12 sm:w-15 sm:h-15 rounded-2xl border-2 border-[#0c0f0e] flex flex-col items-center justify-center"
          style={{
            backgroundColor: isTopRank ? 'var(--accent-gold)' : accent.solid,
            color: '#0c0f0e',
            boxShadow: isTopRank
              ? '0 3px 0 0 #b98900, 0 0 20px -4px var(--accent-gold-glow)'
              : `0 3px 0 0 ${accent.rim}, 0 0 18px -6px ${accent.glow}`,
          }}
        >
          <span className="font-mono-num text-[9px] font-bold leading-none opacity-80">
            Rank
          </span>
          <span className="font-display font-black text-lg sm:text-xl leading-tight tracking-tight">
            {padRank(item.rank)}
          </span>
        </div>
      )}

      {/* Poster Artwork with subtle watched indicator overlay */}
      <div className="print-poster relative shrink-0 w-14 sm:w-[68px] aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#0c0f0e] shadow-[0_6px_16px_rgba(0,0,0,0.45)]">
        <PosterArtwork
          posterPath={item.poster_path}
          title={item.title}
          mediaType={item.media_type}
          size="w185"
          className={`w-full h-full transition-opacity duration-200 ${
            item.watched ? 'opacity-80' : 'opacity-100'
          }`}
        />
        {item.watched && (
          <span
            aria-hidden="true"
            className="no-print absolute top-1 right-1 w-6 h-6 rounded-full border-2 border-[#0c0f0e] flex items-center justify-center"
            style={{
              backgroundColor: 'var(--accent-lime)',
              color: '#0c0f0e',
              boxShadow: '0 0 10px var(--accent-lime-glow)',
            }}
          >
            <CheckCircle2 size={14} strokeWidth={3} />
          </span>
        )}
      </div>

      {/* Title & metadata */}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h3 className="font-display font-bold text-sm sm:text-lg text-[#f6f2e8] leading-snug line-clamp-2 break-words min-w-0">
            {item.title}
          </h3>
          {item.watched && (
            <span
              className="ink-sharp font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#0c0f0e]"
              style={{ backgroundColor: 'var(--accent-lime)', color: '#0c0f0e' }}
            >
              Watched
            </span>
          )}
          {item.media_type === 'tv' && trackedEpisodesCount > 0 && (
            <span className="font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#20e6d2]/55 bg-[#0c1919] text-[#20e6d2]">
              {trackedEpisodesCount}{' '}
              {trackedEpisodesCount === 1 ? 'Episode' : 'Episodes'} Watched
            </span>
          )}
          {excludedFromCalendar && (
            <span className="inline-flex items-center gap-1 font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#ff5a26]/55 bg-[#22120e] text-[#ff9a73]">
              <CalendarOff size={10} />
              Hidden From Calendar
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 font-mono-num text-[11px]">
          <span
            className="ink-sharp px-2 py-0.5 rounded-md border border-[#0c0f0e] text-[10px] font-bold"
            style={{
              backgroundColor:
                item.media_type === 'tv' ? 'var(--accent-aqua)' : 'var(--accent-tangerine)',
              color: '#0c0f0e',
            }}
          >
            {item.media_type === 'tv' ? 'TV Series' : 'Movie'}
          </span>
          <span className="font-bold text-[#e2eae5]">
            {formatReleaseYear(item.release_date)}
          </span>
          <span aria-hidden="true" className="text-[#8da199]">
            /
          </span>
          <span className="text-[#c5d1ca]">
            Added {formatShortDate(item.added_at)}
          </span>

          {/* Compact Inline Date Control + Tiny Calendar Visibility Toggle */}
          {item.watched ? (
            <div
              className="no-print inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[10px] font-bold max-w-full"
              style={{
                backgroundColor: excludedFromCalendar ? '#22120e' : '#0c1512',
                borderColor: excludedFromCalendar
                  ? 'rgba(255, 90, 38, 0.55)'
                  : 'rgba(200, 255, 46, 0.45)',
              }}
            >
              <button
                type="button"
                onClick={onToggleCalendarExclusion}
                aria-pressed={excludedFromCalendar}
                aria-label={
                  excludedFromCalendar
                    ? `Show ${item.title} On Watch Calendar`
                    : `Hide ${item.title} From Watch Calendar`
                }
                title={
                  excludedFromCalendar
                    ? 'Hidden From Calendar — Click To Show Again'
                    : 'Shown On Calendar — Click To Hide'
                }
                className="shrink-0 w-5 h-5 rounded flex items-center justify-center cursor-pointer transition-colors"
                style={{
                  color: excludedFromCalendar ? '#ff7a4d' : '#c8ff2e',
                }}
              >
                {excludedFromCalendar ? (
                  <CalendarOff size={12} strokeWidth={2.5} />
                ) : (
                  <Calendar size={12} strokeWidth={2.5} />
                )}
              </button>
              <input
                type="date"
                value={watchedOn || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) onChangeWatchedDate(val);
                }}
                aria-label={`Change Watched Date For ${item.title}`}
                title="Click Date To Change Watch Date"
                className="bg-transparent text-[#f6f2e8] font-mono-num text-[10px] font-bold focus:outline-none cursor-pointer [color-scheme:dark] max-w-[110px]"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={onToggleCalendarExclusion}
              aria-pressed={excludedFromCalendar}
              aria-label={
                excludedFromCalendar
                  ? `Show ${item.title} On Watch Calendar When Watched`
                  : `Do Not Add ${item.title} To Watch Calendar`
              }
              title={
                excludedFromCalendar
                  ? 'Will Stay Hidden From Calendar When Watched'
                  : 'Click To Exclude From Calendar When Watched'
              }
              className="no-print inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9.5px] font-bold cursor-pointer transition-colors"
              style={{
                backgroundColor: excludedFromCalendar ? '#22120e' : '#0c1512',
                borderColor: excludedFromCalendar
                  ? 'rgba(255, 90, 38, 0.55)'
                  : 'rgba(63, 94, 87, 0.7)',
                color: excludedFromCalendar ? '#ff9a73' : '#a9bbb3',
              }}
            >
              {excludedFromCalendar ? (
                <CalendarOff size={11} strokeWidth={2.5} />
              ) : (
                <Calendar size={11} strokeWidth={2.3} />
              )}
              <span>{excludedFromCalendar ? 'Off Cal' : 'On Cal'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Spaced Action Controls (clear gaps between every button) */}
      <div className="no-print shrink-0 w-full sm:w-auto sm:ml-auto pt-3 sm:pt-0 border-t sm:border-t-0 border-[#243632] flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-2.5">
        <div className="flex items-center gap-2.5 flex-1 sm:flex-none">
          {item.media_type === 'tv' && onTrackEpisodes && (
            <button
              type="button"
              onClick={onTrackEpisodes}
              aria-label={`Track Episodes For ${item.title}`}
              title="Track Episodes"
              className="btn-3d btn-3d-aqua flex-1 sm:flex-none h-8 justify-center px-2.5 text-[10px] tracking-wider whitespace-nowrap"
            >
              <Tv size={12} strokeWidth={2.7} />
              Episodes
            </button>
          )}

          <button
            type="button"
            disabled={busyWatched}
            onClick={onToggleWatched}
            aria-pressed={item.watched}
            aria-busy={busyWatched}
            aria-label={
              item.watched
                ? `Mark ${item.title} As Unwatched`
                : `Mark ${item.title} As Watched`
            }
            title={
              busyWatched
                ? 'Syncing Episodes...'
                : item.watched
                  ? 'Click To Mark Unwatched'
                  : 'Click To Mark Watched'
            }
            className={`btn-3d flex-1 sm:flex-none h-8 justify-center px-3 text-[10px] tracking-wider whitespace-nowrap ${
              item.watched ? 'btn-3d-lime' : 'btn-3d-surface'
            }`}
          >
            {item.watched ? (
              <CheckCircle2 size={12} strokeWidth={2.7} />
            ) : (
              <Circle size={12} strokeWidth={2.4} />
            )}
            {busyWatched
              ? 'Syncing...'
              : item.watched
                ? 'Watched'
                : 'Unwatched'}
          </button>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {canDrag && (
            <>
              <button
                type="button"
                disabled={index === 0}
                onClick={onMoveUp}
                aria-label={`Move ${item.title} Up`}
                title="Move Up"
                className="btn-3d btn-3d-surface w-8 h-8 !p-0 justify-center"
              >
                <ArrowUp size={13} strokeWidth={2.6} />
              </button>
              <button
                type="button"
                disabled={index === totalCount - 1}
                onClick={onMoveDown}
                aria-label={`Move ${item.title} Down`}
                title="Move Down"
                className="btn-3d btn-3d-surface w-8 h-8 !p-0 justify-center"
              >
                <ArrowDown size={13} strokeWidth={2.6} />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${item.title} From Watchlist`}
            title="Remove From Watchlist"
            className="btn-3d btn-3d-surface w-8 h-8 !p-0 justify-center hover:!border-[#e63946] hover:!text-[#ff6b7a]"
          >
            <Trash2 size={13} strokeWidth={2.5} />
          </button>
        </div>
      </div>
    </article>
  );
};
