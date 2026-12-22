-- WATCH AS: Personal Watch History & Statistics Schema
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- Keeps existing per-playlist watched status on public.playlist_items completely independent.
-- Row Level Security (RLS) is strictly enabled so users can only access their own records.

create extension if not exists pgcrypto;

-- Ensure updated_at trigger helper exists
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Create watch_history table
create table if not exists public.watch_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tmdb_id integer not null check (tmdb_id > 0),
  media_type text not null check (media_type in ('movie', 'tv')),
  title text not null check (char_length(trim(title)) between 1 and 200),
  poster_path text,
  release_date text,
  watched_on date not null,
  watch_type text not null default 'first_watch' check (watch_type in ('first_watch', 'rewatch')),
  personal_note text check (personal_note is null or char_length(personal_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes for user_id, watched_on, tmdb_id, and media_type
create index if not exists idx_watch_history_user_id
  on public.watch_history(user_id);

create index if not exists idx_watch_history_watched_on
  on public.watch_history(user_id, watched_on desc, created_at desc);

create index if not exists idx_watch_history_tmdb_id
  on public.watch_history(user_id, tmdb_id, media_type);

create index if not exists idx_watch_history_media_type
  on public.watch_history(user_id, media_type);

-- Prevent accidental exact duplicate viewing events while supporting multiple rewatches
create unique index if not exists uq_watch_history_exact_event
  on public.watch_history(user_id, tmdb_id, media_type, watched_on, watch_type);

-- Trigger to keep updated_at current on every update
drop trigger if exists trg_watch_history_updated_at on public.watch_history;
create trigger trg_watch_history_updated_at
  before update on public.watch_history
  for each row execute function public.handle_updated_at();

-- Strict grants & Row Level Security (RLS)
grant usage on schema public to authenticated;
revoke all on table public.watch_history from anon;
grant select, insert, update, delete on table public.watch_history to authenticated;

alter table public.watch_history enable row level security;

drop policy if exists "watch_history_select_own" on public.watch_history;
create policy "watch_history_select_own"
  on public.watch_history for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "watch_history_insert_own" on public.watch_history;
create policy "watch_history_insert_own"
  on public.watch_history for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "watch_history_update_own" on public.watch_history;
create policy "watch_history_update_own"
  on public.watch_history for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "watch_history_delete_own" on public.watch_history;
create policy "watch_history_delete_own"
  on public.watch_history for delete
  to authenticated
  using (auth.uid() = user_id);

-- Refresh PostgREST schema cache so the new table is available immediately
notify pgrst, 'reload schema';
