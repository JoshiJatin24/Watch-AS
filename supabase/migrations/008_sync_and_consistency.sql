-- WATCH AS: Playlist, Watch History & Calendar Synchronisation Overhaul
-- Safe, idempotent migration. Preserves all existing tables and user data.
-- Row Level Security (RLS) remains strictly enabled on every table.
-- Run this migration in your Supabase SQL Editor or via `supabase db push`.

-- ============================================================
-- 1. Indexes for fast Yearly/Monthly Reports (including History views)
-- ============================================================
create index if not exists idx_episode_progress_user_watched_on_all
  on public.episode_progress(user_id, watched_on desc)
  where watched = true and watched_on is not null;

create index if not exists idx_movie_watch_logs_user_watched_on_all
  on public.movie_watch_logs(user_id, watched_on desc)
  where watched_on is not null;

-- ============================================================
-- 2. Atomic RPC: Toggle Calendar Visibility for a TV Series
--    Updates BOTH movie_watch_logs.exclude_from_calendar AND
--    all episode_progress.exclude_from_calendar rows in one transaction.
--    NEVER modifies watched status, watched_on, watched_at, or playlist_items.
-- ============================================================
create or replace function public.set_series_calendar_visibility(
  p_series_tmdb_id integer,
  p_exclude boolean,
  p_title text default null,
  p_poster_path text default null,
  p_release_date text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing_title text;
  v_existing_poster text;
  v_existing_release text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_series_tmdb_id is null or p_series_tmdb_id <= 0 then
    raise exception 'Invalid series TMDB ID';
  end if;

  select title, poster_path, release_date
    into v_existing_title, v_existing_poster, v_existing_release
  from public.movie_watch_logs
  where user_id = v_uid
    and tmdb_id = p_series_tmdb_id
    and media_type = 'tv';

  insert into public.movie_watch_logs (
    user_id,
    tmdb_id,
    media_type,
    title,
    poster_path,
    release_date,
    exclude_from_calendar
  )
  values (
    v_uid,
    p_series_tmdb_id,
    'tv',
    left(coalesce(nullif(trim(p_title), ''), nullif(trim(v_existing_title), ''), 'Series ' || p_series_tmdb_id), 200),
    coalesce(p_poster_path, v_existing_poster),
    coalesce(p_release_date, v_existing_release),
    coalesce(p_exclude, false)
  )
  on conflict (user_id, tmdb_id, media_type)
  do update set
    exclude_from_calendar = excluded.exclude_from_calendar,
    updated_at = now();

  -- Sync every episode record for this series WITHOUT altering watched / watched_on / watched_at
  update public.episode_progress
  set exclude_from_calendar = coalesce(p_exclude, false),
      updated_at = now()
  where user_id = v_uid
    and series_tmdb_id = p_series_tmdb_id;
end;
$$;

revoke all on function public.set_series_calendar_visibility(integer, boolean, text, text, text) from public;
revoke all on function public.set_series_calendar_visibility(integer, boolean, text, text, text) from anon;
grant execute on function public.set_series_calendar_visibility(integer, boolean, text, text, text) to authenticated;

-- ============================================================
-- 3. Atomic RPC: Set Global Watched Status for a Movie or Series
--    Synchronizes all playlist_items rows owned by auth.uid()
--    plus movie_watch_logs (and episode_progress on unwatch).
--    ALWAYS preserves exclude_from_calendar.
--    Prevents duplicate watch records via unique constraints.
-- ============================================================
create or replace function public.set_global_media_watched(
  p_tmdb_id integer,
  p_media_type text,
  p_watched boolean,
  p_watched_on date default null,
  p_title text default null,
  p_poster_path text default null,
  p_release_date text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_safe_title text;
  v_date date;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_tmdb_id is null or p_tmdb_id <= 0 then
    raise exception 'Invalid TMDB ID';
  end if;

  if p_media_type not in ('movie', 'tv') then
    raise exception 'Invalid media type';
  end if;

  -- Update watched status across ALL playlists owned by this user
  update public.playlist_items pi
  set watched = coalesce(p_watched, false)
  from public.playlists p
  where pi.playlist_id = p.id
    and p.user_id = v_uid
    and pi.tmdb_id = p_tmdb_id
    and pi.media_type = p_media_type;

  if coalesce(p_watched, false) then
    v_date := coalesce(p_watched_on, (now() at time zone 'Asia/Kolkata')::date);

    select coalesce(nullif(trim(p_title), ''), pi.title, 'Title ' || p_tmdb_id)
      into v_safe_title
    from public.playlist_items pi
    join public.playlists p on p.id = pi.playlist_id
    where p.user_id = v_uid
      and pi.tmdb_id = p_tmdb_id
      and pi.media_type = p_media_type
    limit 1;

    v_safe_title := left(coalesce(nullif(trim(v_safe_title), ''), nullif(trim(p_title), ''), 'Title ' || p_tmdb_id), 200);

    insert into public.movie_watch_logs (
      user_id,
      tmdb_id,
      media_type,
      title,
      poster_path,
      release_date,
      watched_on,
      watched_at,
      exclude_from_calendar
    )
    values (
      v_uid,
      p_tmdb_id,
      p_media_type,
      v_safe_title,
      p_poster_path,
      p_release_date,
      v_date,
      now(),
      false
    )
    on conflict (user_id, tmdb_id, media_type)
    do update set
      watched_on = coalesce(public.movie_watch_logs.watched_on, excluded.watched_on),
      watched_at = coalesce(public.movie_watch_logs.watched_at, excluded.watched_at),
      title = coalesce(nullif(trim(excluded.title), ''), public.movie_watch_logs.title),
      poster_path = coalesce(excluded.poster_path, public.movie_watch_logs.poster_path),
      release_date = coalesce(excluded.release_date, public.movie_watch_logs.release_date),
      updated_at = now();
  else
    -- Reset watch date & timestamp while strictly preserving exclude_from_calendar
    update public.movie_watch_logs
    set watched_on = null,
        watched_at = null,
        updated_at = now()
    where user_id = v_uid
      and tmdb_id = p_tmdb_id
      and media_type = p_media_type;

    if p_media_type = 'tv' then
      update public.episode_progress
      set watched = false,
          watched_on = null,
          watched_at = null,
          updated_at = now()
      where user_id = v_uid
        and series_tmdb_id = p_tmdb_id;
    end if;
  end if;
end;
$$;

revoke all on function public.set_global_media_watched(integer, text, boolean, date, text, text, text) from public;
revoke all on function public.set_global_media_watched(integer, text, boolean, date, text, text, text) from anon;
grant execute on function public.set_global_media_watched(integer, text, boolean, date, text, text, text) to authenticated;

-- Refresh PostgREST schema cache so new RPCs are recognized immediately
notify pgrst, 'reload schema';
