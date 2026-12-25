export type MediaType = 'movie' | 'tv';

export type ThemeMode = 'dark' | 'light';

export type CookieConsent = 'unset' | 'all' | 'essential';

export type AccentKey = 'lime' | 'tangerine' | 'aqua' | 'gold' | 'coral' | 'mint';

export type SortMode = 'rank' | 'alpha' | 'date_added';

export type AlphaDirection = 'asc' | 'desc';

export type DateDirection = 'newest' | 'oldest';

export interface Playlist {
  id: string;
  user_id: string;
  name: string;
  description: string;
  accent_key: AccentKey;
  is_ranked: boolean;
  created_at: string;
  updated_at: string;
}

export interface PlaylistItem {
  id: string;
  playlist_id: string;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  rank: number;
  watched: boolean;
  added_at: string;
}

export interface PlaylistWithItems extends Playlist {
  items: PlaylistItem[];
}

export interface UserPreferences {
  user_id: string;
  theme: ThemeMode;
  cookie_consent: CookieConsent;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  utm_captured_at: string | null;
  updated_at: string;
}

export interface UtmParams {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  utm_captured_at: string;
}

export interface TmdbMediaItem {
  id: number;
  media_type: MediaType;
  title: string;
  original_title?: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string | null;
  vote_average: number;
  vote_count: number;
  original_language: string;
  genre_ids: number[];
}

export interface CinemaQuote {
  id: string;
  text: string;
  author: string;
  source: string;
  year: string;
}

export type WatchType = 'first_watch' | 'rewatch';

export interface WatchHistoryEntry {
  id: string;
  user_id: string;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  watched_on: string; // YYYY-MM-DD
  watch_type: WatchType;
  personal_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface WatchHistoryInput {
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  watched_on: string;
  watch_type: WatchType;
  personal_note?: string | null;
}

export interface TmdbGenre {
  id: number;
  name: string;
}

export interface TmdbKeyword {
  id: number;
  name: string;
}

export interface TmdbPersonRef {
  id: number;
  name: string;
}

export interface TmdbCountryRef {
  iso_3166_1: string;
  name: string;
}

export interface TmdbDetailedMetadata {
  id: number;
  media_type: MediaType;
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string | null;
  vote_average: number;
  vote_count: number;
  popularity: number;
  original_language: string;
  genres: TmdbGenre[];
  keywords: TmdbKeyword[];
  cast: TmdbPersonRef[];
  directors: TmdbPersonRef[]; // Directors for movies, Creators for TV series
  writers: TmdbPersonRef[];
  production_countries: TmdbCountryRef[];
  runtime: number | null; // movie runtime in minutes
  episode_run_time: number[]; // tv avg episode runtimes
  number_of_episodes: number | null; // tv total episodes
  number_of_seasons: number | null; // tv total seasons
  fetched_at: number;
}

export interface WatchedUniqueTitle {
  key: string; // `${media_type}:${tmdb_id}`
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  playlistNames: string[];
}

export type RecommendationBadgeKind = 'hybrid' | 'seed' | 'taste' | 'discovery';

export interface ScoredRecommendation {
  item: TmdbMediaItem;
  meta: TmdbDetailedMetadata | null;
  score: number; // 0..100 normalized match score
  seedScore: number; // 0..1
  tasteScore: number; // 0..1
  qualityScore: number; // 0..1
  badge: RecommendationBadgeKind;
  reasons: string[];
  sources: string[];
}

export type PersonRole = 'actor' | 'director' | 'both' | 'creator';

export interface TmdbPersonSearchItem {
  id: number;
  name: string;
  profile_path: string | null;
  known_for_department: string;
  popularity: number;
  known_for_titles: string[];
}

export interface TmdbPersonDetails {
  id: number;
  name: string;
  biography: string;
  profile_path: string | null;
  known_for_department: string;
  birthday: string | null;
  place_of_birth: string | null;
  popularity: number;
}

export interface PersonCreditItem {
  item: TmdbMediaItem;
  roles: Array<'director' | 'actor' | 'creator'>;
  character?: string;
  job?: string;
  isVoice?: boolean;
  personId?: number;
  popularity: number;
  relevanceScore: number;
}

export interface TmdbSeasonSummary {
  id: number;
  season_number: number;
  name: string;
  overview: string;
  poster_path: string | null;
  air_date: string | null;
  episode_count: number;
}

export interface TmdbEpisodeDetail {
  id: number;
  episode_number: number;
  season_number: number;
  name: string;
  overview: string;
  still_path: string | null;
  air_date: string | null;
  runtime: number | null;
  vote_average: number;
}

export interface TmdbSeasonDetails {
  id: number;
  season_number: number;
  name: string;
  overview: string;
  poster_path: string | null;
  air_date: string | null;
  episodes: TmdbEpisodeDetail[];
  fetched_at: number;
}

export interface EpisodeProgressRecord {
  id: string;
  user_id: string;
  series_tmdb_id: number;
  series_title: string;
  series_poster_path: string | null;
  season_number: number;
  episode_number: number;
  episode_tmdb_id: number | null;
  episode_name: string;
  still_path: string | null;
  runtime_minutes: number | null;
  watched: boolean;
  watched_on: string | null; // YYYY-MM-DD in Asia/Kolkata
  watched_at: string | null;
  exclude_from_calendar: boolean;
  created_at: string;
  updated_at: string;
}

export interface MovieWatchLogRecord {
  id: string;
  user_id: string;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  runtime_minutes: number | null;
  watched_on: string | null; // YYYY-MM-DD in Asia/Kolkata
  watched_at: string | null;
  exclude_from_calendar: boolean;
  created_at: string;
  updated_at: string;
}

export interface ManualWatchEntry {
  id: string;
  user_id: string;
  media_type: MediaType;
  tmdb_id: number;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  season_number: number | null;
  episode_number: number | null;
  episode_tmdb_id: number | null;
  episode_name: string;
  still_path: string | null;
  runtime_minutes: number | null;
  watched_on: string; // YYYY-MM-DD in Asia/Kolkata
  watched_at: string;
  exclude_from_calendar: boolean;
  entry_source: 'manual';
  created_at: string;
  updated_at: string;
}

export interface ManualWatchEntryInput {
  media_type: MediaType;
  tmdb_id: number;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  season_number?: number | null;
  episode_number?: number | null;
  episode_tmdb_id?: number | null;
  episode_name?: string;
  still_path?: string | null;
  runtime_minutes?: number | null;
  watched_on: string;
}

export type NewsCategoryId =
  | 'all'
  | 'bollywood'
  | 'hollywood'
  | 'ott'
  | 'anime'
  | 'upcoming_movies'
  | 'web_series'
  | 'trailers'
  | 'casting';

export interface NewsArticle {
  id: string;
  title: string;
  description: string;
  image_url: string | null;
  article_url: string;
  source_name: string;
  category: NewsCategoryId;
  categories: string[];
  language: string;
  country: string | null;
  published_at: string;
  fetched_at: string;
}

export interface TmdbTrailerItem {
  id: string; // `${media_type}:${tmdb_id}:${video_key}`
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  video_key: string;
  video_name: string;
  video_type: string; // Trailer | Teaser
  official: boolean;
  published_at: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string | null;
  vote_average: number;
  vote_count: number;
  original_language: string;
  genre_ids: number[];
  overview: string;
}
