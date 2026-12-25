import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Calendar,
  ChevronDown,
  Clapperboard,
  Film,
  MapPin,
  Mic,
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

const INITIAL_VISIBLE_COUNT = 24;

function formatRoleLabel(roles: PersonCreditItem['roles'], isVoice?: boolean): string {
  const hasDir = roles.includes('director') || roles.includes('creator');
  const hasAct = roles.includes('actor');
  if (hasDir && hasAct) return isVoice ? 'Director & Voice' : 'Director & Actor';
  if (roles.includes('director')) return 'Director';
  if (roles.includes('creator')) return 'Creator';
  if (isVoice) return 'Voice';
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
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_COUNT);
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
  const movieCount = useMemo(
    () => credits.filter((c) => c.item.media_type === 'movie').length,
    [credits]
  );
  const tvCount = useMemo(
    () => credits.filter((c) => c.item.media_type === 'tv').length,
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

  const visibleCredits = useMemo(
    () => filteredCredits.slice(0, visibleCount),
    [filteredCredits, visibleCount]
  );

  const profileUrl = getPosterUrl(person.profile_path, 'w342');
  const deptLabel = toTitleCase(person.known_for_department || 'Cinema');
  const birthYear = person.birthday ? formatReleaseYear(person.birthday) : null;

  return (
    <div className="space-y-7 relative z-10 min-w-0">
      {/* Redesigned Premium Person Information Window (Clean Editorial Cinema Surface) */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 26 }}
        aria-label={`${person.name} Profile`}
        className="relative rounded-[28px] sm:rounded-[32px] border-2 border-[#ffd13b]/55 overflow-hidden min-w-0"
        style={{
          backgroundColor: '#0c1413',
          backgroundImage:
            'radial-gradient(circle at 12% 18%, rgba(255, 209, 59, 0.14), transparent 44%), radial-gradient(circle at 88% 82%, rgba(32, 230, 210, 0.12), transparent 48%), radial-gradient(rgba(255,255,255,0.03) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 100% 100%, 18px 18px',
          boxShadow:
            '0 1px 0 rgba(255,255,255,0.14) inset, 0 8px 0 0 #070a09, 0 28px 60px -18px rgba(0,0,0,0.9)',
        }}
      >
        {/* Slim top accent bar */}
        <div
          aria-hidden="true"
          className="h-1 w-full"
          style={{ backgroundColor: 'var(--accent-gold)' }}
        />

        {/* Subtle editorial corner ticks */}
        <span
          aria-hidden="true"
          className="pointer-events-none hidden sm:block absolute top-5 right-5 w-4 h-4 border-t-2 border-r-2 border-[#20e6d2]/55"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none hidden sm:block absolute bottom-5 right-5 w-4 h-4 border-b-2 border-r-2 border-[#ffd13b]/45"
        />

        <div className="p-5 sm:p-8 lg:p-9 flex flex-col md:flex-row gap-6 sm:gap-8 items-center md:items-start min-w-0">
          {/* Crisp Framed Portrait */}
          <div
            className="shrink-0 w-32 sm:w-40 md:w-44 aspect-[2/3] rounded-2xl overflow-hidden border-[2.5px] border-[#ffd13b]/85 bg-[#101918] flex items-center justify-center"
            style={{
              boxShadow:
                '0 16px 34px rgba(0,0,0,0.78), 0 0 0 4px rgba(12, 20, 19, 0.9), 0 0 26px -10px rgba(255,209,59,0.55)',
            }}
          >
            {profileUrl && !photoFailed ? (
              <img
                src={profileUrl}
                alt={toTitleCase(person.name)}
                onError={() => setPhotoFailed(true)}
                className="w-full h-full object-cover object-top"
              />
            ) : (
              <User size={44} className="text-[#ffd13b]/70" />
            )}
          </div>

          {/* Person Details */}
          <div className="flex-1 min-w-0 w-full space-y-4 text-center md:text-left">
            {/* Department & Metadata Badges */}
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
              <span
                className="ink-sharp font-mono-num text-[10.5px] font-bold px-2.5 py-1 rounded-lg border-2 border-[#0c0f0e]"
                style={{
                  backgroundColor: 'var(--accent-gold)',
                  color: '#0c0f0e',
                }}
              >
                {deptLabel === 'Directing'
                  ? 'Director'
                  : deptLabel === 'Acting'
                    ? 'Actor'
                    : deptLabel}
              </span>
              {birthYear && birthYear !== 'TBA' && (
                <span className="inline-flex items-center gap-1 font-mono-num text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-[#354a45] bg-[#111b1a] text-[#d6e2dc]">
                  <Calendar size={12} className="text-[#20e6d2]" />
                  Born {birthYear}
                </span>
              )}
              {person.place_of_birth && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-lg border border-[#354a45] bg-[#111b1a] text-[#cdd8d1] max-w-full">
                  <MapPin size={12} className="text-[#ffd13b] shrink-0" />
                  <span className="truncate">{toTitleCase(person.place_of_birth)}</span>
                </span>
              )}
            </div>

            {/* Name */}
            <h2 className="font-display font-black text-2xl sm:text-4xl lg:text-[2.6rem] text-[#f6f2e8] leading-[1.08] tracking-[-0.03em] break-words">
              {toTitleCase(person.name)}
            </h2>

            {/* Compact Verified Credit Counts */}
            {!loading && credits.length > 0 && (
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 sm:gap-2.5">
                <span className="inline-flex items-center gap-1.5 font-mono-num text-[11px] font-bold px-3 py-1.5 rounded-xl border border-[#c8ff2e]/40 bg-[#101911] text-[#c8ff2e]">
                  <Film size={12} />
                  {movieCount} {movieCount === 1 ? 'Movie' : 'Movies'}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono-num text-[11px] font-bold px-3 py-1.5 rounded-xl border border-[#20e6d2]/40 bg-[#0d1919] text-[#20e6d2]">
                  <Tv size={12} />
                  {tvCount} {tvCount === 1 ? 'Series' : 'Series'}
                </span>
                {directedCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-mono-num text-[11px] font-bold px-3 py-1.5 rounded-xl border border-[#ffd13b]/40 bg-[#19160c] text-[#ffd13b]">
                    <Clapperboard size={12} />
                    {directedCount} Directed
                  </span>
                )}
              </div>
            )}

            {/* Biography */}
            {person.biography ? (
              <p className="text-sm leading-relaxed text-[#d4dfda] max-w-3xl mx-auto md:mx-0 line-clamp-4">
                {toTitleCase(person.biography)}
              </p>
            ) : (
              !loading && (
                <p className="text-xs text-[#9cb0a8]">
                  Biography Is Not Available On TMDB For This Person.
                </p>
              )
            )}

            {/* Action Row */}
            <div className="pt-1 flex flex-wrap items-center justify-center md:justify-start gap-2.5">
              <button
                type="button"
                onClick={onNewSearch}
                className="btn-3d btn-3d-surface h-10 px-4 text-xs tracking-wider"
              >
                <Search size={14} strokeWidth={2.5} />
                New Search
              </button>
              <span className="font-mono-num text-[10.5px] text-[#9bb0a7]">
                Verified TMDB Person ID #{person.id}
              </span>
            </div>
          </div>
        </div>
      </motion.section>

      {/* Filmography Deck */}
      <section className="insights-cinema-bg rounded-[28px] sm:rounded-[32px] p-4 sm:p-7 space-y-6 min-w-0 overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 min-w-0">
          <div className="space-y-1 min-w-0">
            <p className="font-mono-num text-[11px] font-bold tracking-[0.06em] text-[#ffd13b]">
              Verified Cast &amp; Directing Credits
            </p>
            <h3 className="font-display font-black text-xl sm:text-3xl text-[#f6f2e8] break-words">
              {toTitleCase(person.name)} Filmography ({filteredCredits.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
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
                    onClick={() => {
                      setRoleFilter(r.id);
                      setVisibleCount(INITIAL_VISIBLE_COUNT);
                    }}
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
                  onClick={() => {
                    setMediaFilter(m.id);
                    setVisibleCount(INITIAL_VISIBLE_COUNT);
                  }}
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
            No Verified Credits Match This Filter. Try Switching To All Credits Or All Types.
          </div>
        )}

        {!loading && !error && visibleCredits.length > 0 && (
          <>
            <div className="grid gap-4 sm:gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 min-w-0">
              {visibleCredits.map((credit, idx) => {
                const { item, roles, character, isVoice } = credit;
                const isTv = item.media_type === 'tv';
                const roleLabel = formatRoleLabel(roles, isVoice);
                const isDir = roles.includes('director') || roles.includes('creator');

                return (
                  <motion.article
                    key={`${item.media_type}-${item.id}`}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: Math.min((idx % 12) * 0.02, 0.2) }}
                    className="group min-w-0 w-full overflow-hidden rounded-[22px] border-2 border-[var(--border-strong)] bg-[#0b1211]/94 p-3 flex flex-col gap-3 transition-[transform,border-color] duration-150 hover:-translate-y-1 hover:border-[#ffd13b]"
                    style={{
                      boxShadow: '0 12px 26px -12px rgba(0,0,0,0.85), 3px 4px 0 0 #070a09',
                    }}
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
                          className="ink-sharp inline-flex items-center gap-1 font-mono-num text-[9px] font-bold px-2 py-0.5 rounded-md border border-[#0c0f0e]"
                          style={{
                            backgroundColor: isDir
                              ? 'var(--accent-lime)'
                              : isVoice
                                ? 'var(--accent-tangerine)'
                                : 'var(--accent-aqua)',
                            color: '#0c0f0e',
                          }}
                        >
                          {isVoice && <Mic size={9} strokeWidth={2.8} />}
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
                          Watchlist
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 flex flex-col gap-1 px-0.5 min-w-0">
                      <span
                        className="font-mono-num text-[10px] font-bold"
                        style={{ color: isTv ? '#20e6d2' : '#ffd13b' }}
                      >
                        {isTv ? 'TV Series' : 'Movie'} · {formatReleaseYear(item.release_date)}
                      </span>
                      <h4 className="font-display font-bold text-sm text-[#f6f2e8] line-clamp-2 group-hover:text-[#ffd13b] transition-colors break-words">
                        {toTitleCase(item.title)}
                      </h4>
                      {character && (
                        <p className="text-[11px] text-[#a9bbb3] line-clamp-1">
                          As {toTitleCase(character)}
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

            {/* Load More Credits Control (never silently truncates valid filmography) */}
            {filteredCredits.length > visibleCredits.length && (
              <div className="pt-2 flex flex-col items-center gap-2">
                <p className="font-mono-num text-[11px] text-[#a9bbb3]">
                  Showing {visibleCredits.length} Of {filteredCredits.length} Verified Works
                </p>
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 24)}
                  className="btn-3d btn-3d-gold h-10 px-6 text-xs tracking-wider"
                >
                  <ChevronDown size={15} strokeWidth={2.8} />
                  Show More Works ({filteredCredits.length - visibleCredits.length} Remaining)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
