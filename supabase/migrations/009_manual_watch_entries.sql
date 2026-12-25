-- WATCH AS: Manual Watch History Entries Schema
-- Strictly independent from playlists, playlist_items, episode_progress, and movie_watch_logs.
-- Safe to run multiple times (idempotent) in Supabase SQL Editor or via `supabase db push`.
-- Preserves all existing tables and user viewing records.
-- Row Level Security (RLS) is strictly enabled so users can only access their own records.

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

create table if not exists public.manual_watch_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  media_type text not null check (media_type in ('movie', 'tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  title text not null check (char_length(trim(title)) between 1 and 200),
  poster_path text,
  release_date text,
  season_number integer check (season_number is null or season_number >= 0),
  episode_number integer check (episode_number is null or episode_number >= 1),
  episode_tmdb_id integer,
  episode_name text not null default '' check (char_length(episode_name) <= 200),
  still_path text,
  runtime_minutes integer check (runtime_minutes is null or runtime_minutes >= 0),
  watched_on date not null,
  watched_at timestamptz not null default now(),
  exclude_from_calendar boolean not null default false,
  entry_source text not null default 'manual' check (entry_source = 'manual'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_manual_watch_shape check (
    (media_type = 'movie' and season_number is null and episode_number is null)
    or
    (media_type = 'tv' and season_number is not null and episode_number is not null)
  )
);

-- Fast lookups by user, date, and title
create index if not exists idx_manual_watch_entries_user_id
  on public.manual_watch_entries(user_id);

create index if not exists idx_manual_watch_entries_user_date
  on public.manual_watch_entries(user_id, watched_on desc, created_at desc);

create index if not exists idx_manual_watch_entries_user_media
  on public.manual_watch_entries(user_id, media_type, tmdb_id);

-- Prevent accidental duplicate entries on the EXACT SAME date,
-- while allowing legitimate repeated watches on DIFFERENT dates.
create unique index if not exists uq_manual_watch_movie_date
  on public.manual_watch_entries(user_id, tmdb_id, watched_on)
  where media_type = 'movie';

create unique index if not exists uq_manual_watch_episode_date
  on public.manual_watch_entries(user_id, tmdb_id, season_number, episode_number, watched_on)
  where media_type = 'tv';

drop trigger if exists trg_manual_watch_entries_updated_at on public.manual_watch_entries;
create trigger trg_manual_watch_entries_updated_at
  before update on public.manual_watch_entries
  for each row execute function public.handle_updated_at();

-- Strict grants & Row Level Security (RLS)
grant usage on schema public to authenticated;
revoke all on table public.manual_watch_entries from anon;
grant select, insert, update, delete on table public.manual_watch_entries to authenticated;

alter table public.manual_watch_entries enable row level security;

drop policy if exists "manual_watch_entries_select_own" on public.manual_watch_entries;
create policy "manual_watch_entries_select_own"
  on public.manual_watch_entries for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "manual_watch_entries_insert_own" on public.manual_watch_entries;
create policy "manual_watch_entries_insert_own"
  on public.manual_watch_entries for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "manual_watch_entries_update_own" on public.manual_watch_entries;
create policy "manual_watch_entries_update_own"
  on public.manual_watch_entries for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "manual_watch_entries_delete_own" on public.manual_watch_entries;
create policy "manual_watch_entries_delete_own"
  on public.manual_watch_entries for delete
  to authenticated
  using (auth.uid() = user_id);

-- Refresh PostgREST schema cache so the new table is available immediately
notify pgrst, 'reload schema';
