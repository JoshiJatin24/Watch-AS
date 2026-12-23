// Single source of truth for genre aggregation and ranking across Watch AS.
// Always sorts strictly by actual numerical viewing count in descending order,
// with deterministic alphabetical tie-breaking. Never applies recommendation damping.

export interface GenreCountInput {
  id: number | string;
  name: string;
  count: number;
}

export interface RankedGenreRow {
  id: string;
  name: string;
  count: number;
  percent: number;
}

/**
 * Sorts genre entries strictly by numerical count descending,
 * then alphabetically by genre name for consistent tie-breaking.
 */
export function rankGenresByCount(
  entries: GenreCountInput[],
  limit?: number
): RankedGenreRow[] {
  const normalized = entries
    .map((entry) => ({
      id: String(entry.id),
      name: (entry.name || 'Unknown').trim() || 'Unknown',
      count: Number.isFinite(Number(entry.count)) ? Math.max(0, Number(entry.count)) : 0,
    }))
    .filter((entry) => entry.count > 0);

  normalized.sort((a, b) => {
    const diff = b.count - a.count;
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  const sliced = typeof limit === 'number' && limit > 0 ? normalized.slice(0, limit) : normalized;
  const maxCount = Math.max(1, sliced[0]?.count ?? 1);

  return sliced.map((entry) => ({
    ...entry,
    percent: Math.round((entry.count / maxCount) * 100),
  }));
}

/**
 * Aggregates unique titles -> genres -> exact numerical title counts,
 * guaranteeing every displayed count and rank come from the exact same data source.
 */
export function aggregateGenresFromTitleLists(
  genreNames: Map<number, string>,
  genreToTitles: Map<number, string[]>,
  limit?: number
): RankedGenreRow[] {
  const entries: GenreCountInput[] = [];
  for (const [id, titles] of genreToTitles.entries()) {
    const uniqueCount = new Set(titles).size;
    if (uniqueCount <= 0) continue;
    entries.push({
      id,
      name: genreNames.get(id) || 'Unknown',
      count: uniqueCount,
    });
  }
  return rankGenresByCount(entries, limit);
}

/**
 * Aggregates genre counts from a deduplicated list of media items with genre arrays.
 */
export function aggregateGenresFromMediaRecords(
  items: Array<{ genres: Array<{ id: number; name: string }> }>,
  limit?: number
): RankedGenreRow[] {
  const counts = new Map<number, { name: string; count: number }>();

  for (const item of items) {
    const seenForItem = new Set<number>();
    for (const genre of item.genres) {
      if (!genre || seenForItem.has(genre.id)) continue;
      seenForItem.add(genre.id);
      const current = counts.get(genre.id);
      if (current) {
        current.count += 1;
      } else {
        counts.set(genre.id, { name: genre.name || 'Unknown', count: 1 });
      }
    }
  }

  const entries: GenreCountInput[] = Array.from(counts.entries()).map(([id, info]) => ({
    id,
    name: info.name,
    count: info.count,
  }));

  return rankGenresByCount(entries, limit);
}
