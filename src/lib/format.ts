import type { PlaylistWithItems } from '../types';

export function formatReleaseDate(dateStr?: string | null): string {
  if (!dateStr) return 'TBA';
  const parsed = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 'TBA';
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatReleaseYear(dateStr?: string | null): string {
  if (!dateStr) return 'TBA';
  const match = dateStr.match(/^\d{4}/);
  return match ? match[0] : 'TBA';
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return 'Not yet synced';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Not yet synced';
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return 'Unknown';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Unknown';
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function padRank(num: number): string {
  return num < 10 ? `0${num}` : String(num);
}

export function formatPlaylistForCopy(playlist: PlaylistWithItems): string {
  const header = [
    `WATCH AS Watchlist: ${playlist.name}`,
    playlist.description ? playlist.description : null,
    `Titles: ${playlist.items.length}`,
    `Updated: ${formatShortDate(playlist.updated_at)}`,
    '----------------------------------------',
  ]
    .filter(Boolean)
    .join('\n');

  if (playlist.items.length === 0) {
    return `${header}\n(No titles added yet)`;
  }

  const ordered = playlist.is_ranked
    ? [...playlist.items].sort((a, b) => a.rank - b.rank)
    : [...playlist.items].sort(
        (a, b) => new Date(b.added_at).getTime() - new Date(a.added_at).getTime()
      );

  const lines = ordered.map((item) => {
    const year = formatReleaseYear(item.release_date);
    const kind = item.media_type === 'movie' ? 'Movie' : 'Series';
    const watchTag = item.watched ? ' [Watched]' : '';
    return playlist.is_ranked
      ? `${padRank(item.rank)}. ${item.title} (${year}) [${kind}]${watchTag}`
      : `- ${item.title} (${year}) [${kind}]${watchTag}`;
  });

  return `${header}\n${lines.join('\n')}`;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to execCommand fallback
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function toTitleCase(input: string): string {
  if (!input) return '';
  return input
    .trim()
    .split(/\s+/)
    .map((word) => {
      const stripped = word.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
      // Preserve common uppercase acronyms & Roman numerals
      if (
        /^(TMDB|TV|USA|UK|US|NYC|LA|FBI|CIA|DEA|CEO|CGI|WWII|WWI|AI|HI|KO|JA|FR|ES|II|III|IV|V|VI)$/.test(
          stripped
        )
      ) {
        return word;
      }
      // Capitalize first letter of each word segment (including after hyphens, slashes, quotes, parentheses)
      return word.replace(
        /(^|[-–—/("'“‘])([a-zA-Z])([a-zA-Z']*)/g,
        (_m, prefix: string, first: string, rest: string) =>
          prefix + first.toUpperCase() + rest.toLowerCase()
      );
    })
    .join(' ');
}

export const GENRE_MAP: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
};
