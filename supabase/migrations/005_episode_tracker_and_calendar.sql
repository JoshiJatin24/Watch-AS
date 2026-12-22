-- WATCH AS: Episode-by-Episode Tracker + Watch Calendar Schema
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- Preserves all existing playlists, playlist_items, and watched statuses.
-- Row Level Security (RLS) is strictly enabled on every table.
-- Default timezone convention: Asia/Kolkata (dates stored as YYYY-MM-DD local dates).

create extension if not exists pgcrypto;

create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Individual TV Episode Watch Records
create table if not exists public.episode_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  series_tmdb_id integer not null check (series_tmdb_id > 0),
  series_title text not null check (char_length(trim(series_title)) between 1 and 200),
  series_poster_path text,
  season_number integer not null check (season_number >= 0),
  episode_number integer not null check (episode_number >= 1),
  episode_tmdb_id integer,
  episode_name text not null default '',
  still_path text,
  runtime_minutes integer check (runtime_minutes is null or runtime_minutes >= 0),
  watched boolean not null default true,
  watched_on date,
  watched_at timestamptz,
  exclude_from_calendar boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_episode_progress_user_ep
    unique (user_id, series_tmdb_id, season_number, episode_number)
);

create index if not exists idx_episode_progress_user_id
  on public.episode_progress(user_id);

create index if not exists idx_episode_progress_user_series
  on public.episode_progress(user_id, series_tmdb_id, season_number);

create index if not exists idx_episode_progress_user_watched_on
  on public.episode_progress(user_id, watched_on desc)
  where watched = true and exclude_from_calendar = false and watched_on is not null;

drop trigger if exists trg_episode_progress_updated_at on public.episode_progress;
create trigger trg_episode_progress_updated_at
  before update on public.episode_progress
  for each row execute function public.handle_updated_at();

-- 2. Dated Watch Logs & Calendar Visibility Settings for Movies (and Series preference)
create table if not exists public.movie_watch_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tmdb_id integer not null check (tmdb_id > 0),
  media_type text not null check (media_type in ('movie', 'tv')),
  title text not null check (char_length(trim(title)) between 1 and 200),
  poster_path text,
  release_date text,
  runtime_minutes integer check (runtime_minutes is null or runtime_minutes >= 0),
  watched_on date,
  watched_at timestamptz,
  exclude_from_calendar boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_movie_watch_logs_user_media
    unique (user_id, tmdb_id, media_type)
);

create index if not exists idx_movie_watch_logs_user_id
  on public.movie_watch_logs(user_id);

create index if not exists idx_movie_watch_logs_user_watched_on
  on public.movie_watch_logs(user_id, watched_on desc)
  where exclude_from_calendar = false and watched_on is not null;

drop trigger if exists trg_movie_watch_logs_updated_at on public.movie_watch_logs;
create trigger trg_movie_watch_logs_updated_at
  before update on public.movie_watch_logs
  for each row execute function public.handle_updated_at();

-- 3. Strict Privileges & Row Level Security (RLS)
grant usage on schema public to authenticated;
revoke all on table public.episode_progress from anon;
revoke all on table public.movie_watch_logs from anon;
grant select, insert, update, delete on table public.episode_progress to authenticated;
grant select, insert, update, delete on table public.movie_watch_logs to authenticated;

alter table public.episode_progress enable row level security;
alter table public.movie_watch_logs enable row level security;

-- episode_progress policies
drop policy if exists "episode_progress_select_own" on public.episode_progress;
create policy "episode_progress_select_own"
  on public.episode_progress for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "episode_progress_insert_own" on public.episode_progress;
create policy "episode_progress_insert_own"
  on public.episode_progress for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "episode_progress_update_own" on public.episode_progress;
create policy "episode_progress_update_own"
  on public.episode_progress for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "episode_progress_delete_own" on public.episode_progress;
create policy "episode_progress_delete_own"
  on public.episode_progress for delete
  to authenticated
  using (auth.uid() = user_id);

-- movie_watch_logs policies
drop policy if exists "movie_watch_logs_select_own" on public.movie_watch_logs;
create policy "movie_watch_logs_select_own"
  on public.movie_watch_logs for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "movie_watch_logs_insert_own" on public.movie_watch_logs;
create policy "movie_watch_logs_insert_own"
  on public.movie_watch_logs for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "movie_watch_logs_update_own" on public.movie_watch_logs;
create policy "movie_watch_logs_update_own"
  on public.movie_watch_logs for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "movie_watch_logs_delete_own" on public.movie_watch_logs;
create policy "movie_watch_logs_delete_own"
  on public.movie_watch_logs for delete
  to authenticated
  using (auth.uid() = user_id);

-- Refresh PostgREST schema cache so new tables are recognized immediately
notify pgrst, 'reload schema';
