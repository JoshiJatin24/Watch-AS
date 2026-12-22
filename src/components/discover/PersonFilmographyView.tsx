import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Clapperboard,
  Film,
  Plus,
  Search,
  Tv,
  User,
} from 'lucide-react';
import type {
  MediaType,
  PersonCreditItem,
  TmdbMediaItem,
  TmdbPersonDetails,
} from '../../types';
import { getPosterUrl } from '../../lib/tmdb';
import { formatReleaseYear, toTitleCase } from '../../lib/format';
import { PosterArtwork } from '../PosterArtwork';
import { CinemaLoader } from '../CinemaLoader';

interface PersonFilmographyViewProps {
  person: TmdbPersonDetails;
  credits: PersonCreditItem[];
  loading: boolean;
  error: string | null;
  onAddMediaToPlaylist: (media: TmdbMediaItem) => void;
  onSuggestFromTitle: (media: TmdbMediaItem) => void;
  onNewSearch: () => void;
}

function formatRoleLabel(roles: PersonCreditItem['roles']): string {
  const hasDir = roles.includes('director') || roles.includes('creator');
  const hasAct = roles.includes('actor');
  if (hasDir && hasAct) return 'Director & Actor';
  if (roles.includes('director')) return 'Director';
  if (roles.includes('creator')) return 'Creator';
  return 'Actor';
}

export const PersonFilmographyView: React.FC<PersonFilmographyViewProps> = ({
  person,
  credits,
  loading,
  error,
  onAddMediaToPlaylist,
  onSuggestFromTitle,
  onNewSearch,
}) => {
  const defaultRoleFilter = useMemo<'all' | 'directed' | 'acted'>(() => {
    const dept = (person.known_for_department || '').toLowerCase();
    const directedCount = credits.filter((c) =>
      c.roles.some((r) => r === 'director' || r === 'creator')
    ).length;
    if ((dept === 'directing' || dept === 'writing') && directedCount > 0) {
      return 'directed';
    }
    return 'all';
  }, [person.known_for_department, credits]);

  const [roleFilter, setRoleFilter] = useState<'all' | 'directed' | 'acted'>(
    defaultRoleFilter
  );
  const [mediaFilter, setMediaFilter] = useState<'all' | MediaType>('all');
  const [photoFailed, setPhotoFailed] = useState(false);

  const directedCount = useMemo(
    () =>
      credits.filter((c) =>
        c.roles.some((r) => r === 'director' || r === 'creator')
      ).length,
    [credits]
  );
  const actedCount = useMemo(
    () => credits.filter((c) => c.roles.includes('actor')).length,
    [credits]
  );

  const filteredCredits = useMemo(() => {
    return credits.filter((c) => {
      if (roleFilter === 'directed') {
        if (!c.roles.some((r) => r === 'director' || r === 'creator')) return false;
      } else if (roleFilter === 'acted') {
        if (!c.roles.includes('actor')) return false;
      }
      if (mediaFilter !== 'all' && c.item.media_type !== mediaFilter) return false;
      return true;
    });
  }, [credits, roleFilter, mediaFilter]);

  const profileUrl = getPosterUrl(person.profile_path, 'w342');
  const deptLabel = toTitleCase(person.known_for_department || 'Cinema');

  return (
    <div className="space-y-8 relative z-10">
      {/* Person Hero Card */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 26 }}
        className="window-movies-bg rounded-[32px] border-2 border-[#ffd13b]/60 p-6 sm:p-8 flex flex-col md:flex-row gap-6 sm:gap-8 items-start"
      >
        <div
          className="shrink-0 w-28 sm:w-36 aspect-[2/3] rounded-2xl overflow-hidden border-[3px] border-[#ffd13b] bg-[#0e1514] flex items-center justify-center"
          style={{
            boxShadow:
              '0 18px 36px rgba(0,0,0,0.72), 0 0 26px -6px rgba(255,209,59,0.45)',
          }}
        >
          {profileUrl && !photoFailed ? (
            <img
              src={profileUrl}
              alt={person.name}
              onError={() => setPhotoFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <User size={40} className="text-[#ffd13b]/70" />
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="ink-sharp font-mono-num text-[11px] font-bold px-2.5 py-1 rounded-lg border-2 border-[#0c0f0e]"
              style={{
                backgroundColor: 'var(--accent-gold)',
                color: '#0c0f0e',
              }}
            >
              {deptLabel}
            </span>
            {directedCount > 0 && (
              <span className="font-mono-num text-xs font-bold text-[#c8ff2e]">
                {directedCount} Directed
              </span>
            )}
            {actedCount > 0 && (
              <span className="font-mono-num text-xs font-bold text-[#20e6d2]">
                {actedCount} Acting Credits
              </span>
            )}
          </div>

          <h2 className="font-display font-black text-2xl sm:text-4xl text-[#f6f2e8] leading-tight headline-extrude">
            {person.name}
          </h2>

          {person.place_of_birth && (
            <p className="font-mono-num text-xs text-[#cdd8d1]">
              {person.place_of_birth}
            </p>
          )}

          {person.biography && (
            <p className="text-sm leading-relaxed text-[#dbe3de] max-w-3xl line-clamp-3">
              {toTitleCase(person.biography)}
            </p>
          )}

          <div className="pt-1 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onNewSearch}
              className="btn-3d btn-3d-surface px-4 py-2.5 text-[11px] tracking-wider"
            >
              <Search size={14} strokeWidth={2.5} />
              New Search
            </button>
          </div>
        </div>
      </motion.section>

      {/* Filmography Deck */}
      <section className="insights-cinema-bg rounded-[32px] p-5 sm:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="font-mono-num text-[11px] font-bold tracking-[0.12em] text-[#ffd13b]">
              Verified TMDB Filmography
            </p>
            <h3 className="font-display font-black text-2xl sm:text-3xl text-[#f6f2e8] headline-extrude">
              {person.name} Works ({filteredCredits.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Role Filter */}
            {(
              [
                { id: 'all', label: 'All Credits', count: credits.length },
                { id: 'directed', label: 'Directed', count: directedCount },
                { id: 'acted', label: 'Acted', count: actedCount },
              ] as const
            )
              .filter((r) => r.id === 'all' || r.count > 0)
              .map((r) => {
                const active = roleFilter === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRoleFilter(r.id)}
                    className={`btn-3d h-9 px-3.5 text-[11px] tracking-wider ${
                      active ? 'btn-3d-lime' : 'btn-3d-surface'
                    }`}
                  >
                    {r.id === 'directed' && <Clapperboard size={13} />}
                    {r.label} ({r.count})
                  </button>
                );
              })}

            {/* Media Type Filter */}
            {(
              [
                { id: 'all', label: 'All Types' },
                { id: 'movie', label: 'Movies' },
                { id: 'tv', label: 'Series' },
              ] as const
            ).map((m) => {
              const active = mediaFilter === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMediaFilter(m.id)}
                  className={`btn-3d h-9 px-3 text-[11px] tracking-wider ${
                    active
                      ? m.id === 'tv'
                        ? 'btn-3d-aqua'
                        : 'btn-3d-tangerine'
                      : 'btn-3d-surface'
                  }`}
                >
                  {m.id === 'movie' && <Film size={12} />}
                  {m.id === 'tv' && <Tv size={12} />}
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {loading && <CinemaLoader compact label="Loading Filmography From TMDB" />}

        {!loading && error && (
          <div
            role="alert"
            className="rounded-2xl border-2 border-[#e63946] bg-[#210d10]/90 p-5 text-sm text-[#f6f2e8]"
          >
            {error}
          </div>
        )}

        {!loading && !error && filteredCredits.length === 0 && (
          <div className="rounded-2xl border-2 border-dashed border-[#4d6760] bg-[#0b1211]/80 p-10 text-center text-sm text-[#cdd8d1]">
            No Credits Match This Filter. Try Switching To All Credits Or All Types.
          </div>
        )}

        {!loading && !error && filteredCredits.length > 0 && (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredCredits.slice(0, 24).map((credit, idx) => {
              const { item, roles, character } = credit;
              const isTv = item.media_type === 'tv';
              const roleLabel = formatRoleLabel(roles);
              const isDir = roles.includes('director') || roles.includes('creator');

              return (
                <motion.article
                  key={`${item.media_type}-${item.id}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: Math.min(idx * 0.025, 0.25) }}
                  className="group rounded-[22px] border-2 border-[var(--border-strong)] bg-[#0b1211]/94 p-3 flex flex-col gap-3 transition-[transform,border-color] duration-150 hover:-translate-y-1.5 hover:border-[#ffd13b]"
                  style={{ boxShadow: '0 12px 26px -12px rgba(0,0,0,0.85), 3px 4px 0 0 #070a09' }}
                >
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
                          backgroundColor: isDir
                            ? 'var(--accent-lime)'
                            : 'var(--accent-aqua)',
                          color: '#0c0f0e',
                        }}
                      >
                        {roleLabel}
                      </span>
                      {item.vote_average > 0 && (
                        <span
                          className="ink-sharp font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-md border border-[#0c0f0e]"
                          style={{
                            backgroundColor: 'var(--accent-gold)',
                            color: '#0c0f0e',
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
                      >
                        <Plus size={13} strokeWidth={3} />
                        Playlist
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 flex flex-col gap-1 px-0.5">
                    <span
                      className="font-mono-num text-[10px] font-bold"
                      style={{ color: isTv ? '#20e6d2' : '#ffd13b' }}
                    >
                      {isTv ? 'TV Series' : 'Movie'} · {formatReleaseYear(item.release_date)}
                    </span>
                    <h4 className="font-display font-bold text-sm text-[#f6f2e8] line-clamp-2 group-hover:text-[#ffd13b] transition-colors">
                      {item.title}
                    </h4>
                    {character && (
                      <p className="text-[11px] text-[#a9bbb3] line-clamp-1">
                        As {character}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSuggestFromTitle(item)}
                    className="btn-3d btn-3d-surface w-full py-2 text-[10px] tracking-wider"
                  >
                    <Search size={12} strokeWidth={2.6} />
                    Suggest From This
                  </button>
                </motion.article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
