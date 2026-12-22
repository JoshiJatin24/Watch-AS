-- WATCH AS: Initial Supabase Database Schema
-- Run this migration in your Supabase SQL Editor (Dashboard -> SQL Editor -> New Query)
-- or via the Supabase CLI (`supabase db push`).

-- 1. Extensions
create extension if not exists pgcrypto;

-- 2. Playlists
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 400),
  accent_key text not null default 'lime' check (
    accent_key in ('lime', 'tangerine', 'aqua', 'gold', 'coral', 'mint')
  ),
  is_ranked boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_playlists_user_id on public.playlists(user_id);
create index if not exists idx_playlists_updated_at on public.playlists(user_id, updated_at desc);

-- 3. Playlist Items
create table if not exists public.playlist_items (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  tmdb_id integer not null check (tmdb_id > 0),
  media_type text not null check (media_type in ('movie', 'tv')),
  title text not null check (char_length(trim(title)) between 1 and 200),
  poster_path text,
  release_date text,
  rank integer not null default 1 check (rank >= 1),
  watched boolean not null default false,
  added_at timestamptz not null default now(),
  constraint uq_playlist_item unique (playlist_id, tmdb_id, media_type)
);

create index if not exists idx_playlist_items_rank on public.playlist_items(playlist_id, rank asc);
create index if not exists idx_playlist_items_added on public.playlist_items(playlist_id, added_at desc);

-- 4. User Preferences
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  cookie_consent text not null default 'unset' check (cookie_consent in ('unset', 'all', 'essential')),
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,
  utm_captured_at timestamptz,
  updated_at timestamptz not null default now()
);

-- 5. Contact Messages (genuine backend storage for Floating Contact Button)
create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  name text not null check (char_length(trim(name)) between 1 and 100),
  email text not null check (char_length(trim(email)) between 3 and 254),
  message text not null check (char_length(trim(message)) between 5 and 2000),
  page_url text,
  created_at timestamptz not null default now()
);

-- 6. Automatic updated_at triggers
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_playlists_updated_at on public.playlists;
create trigger trg_playlists_updated_at
  before update on public.playlists
  for each row execute function public.handle_updated_at();

drop trigger if exists trg_user_preferences_updated_at on public.user_preferences;
create trigger trg_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.handle_updated_at();

-- Touch parent playlist updated_at when items change
create or replace function public.touch_parent_playlist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'DELETE') then
    update public.playlists set updated_at = now() where id = old.playlist_id;
    return old;
  else
    update public.playlists set updated_at = now() where id = new.playlist_id;
    return new;
  end if;
end;
$$;

drop trigger if exists trg_playlist_items_touch on public.playlist_items;
create trigger trg_playlist_items_touch
  after insert or update or delete on public.playlist_items
  for each row execute function public.touch_parent_playlist();

-- 7. Atomic rank reordering RPC (enforces ownership strictly via auth.uid())
create or replace function public.reorder_playlist_items(
  p_playlist_id uuid,
  p_item_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_idx integer;
  v_id uuid;
begin
  select user_id into v_owner
  from public.playlists
  where id = p_playlist_id;

  if v_owner is null or v_owner <> auth.uid() then
    raise exception 'Not authorized to reorder this playlist';
  end if;

  v_idx := 1;
  foreach v_id in array p_item_ids loop
    update public.playlist_items
    set rank = v_idx
    where id = v_id
      and playlist_id = p_playlist_id;
    v_idx := v_idx + 1;
  end loop;

  update public.playlists
  set updated_at = now()
  where id = p_playlist_id;
end;
$$;

revoke all on function public.reorder_playlist_items(uuid, uuid[]) from public;
grant execute on function public.reorder_playlist_items(uuid, uuid[]) to authenticated;

-- 8. Row Level Security (RLS) & Table Privileges
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.playlists to authenticated;
grant select, insert, update, delete on table public.playlist_items to authenticated;
grant select, insert, update on table public.user_preferences to authenticated;
grant insert on table public.contact_messages to anon, authenticated;
grant select on table public.contact_messages to authenticated;

alter table public.playlists enable row level security;
alter table public.playlist_items enable row level security;
alter table public.user_preferences enable row level security;
alter table public.contact_messages enable row level security;

-- Playlists policies
drop policy if exists "playlists_select_own" on public.playlists;
create policy "playlists_select_own"
  on public.playlists for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "playlists_insert_own" on public.playlists;
create policy "playlists_insert_own"
  on public.playlists for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "playlists_update_own" on public.playlists;
create policy "playlists_update_own"
  on public.playlists for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "playlists_delete_own" on public.playlists;
create policy "playlists_delete_own"
  on public.playlists for delete
  to authenticated
  using (auth.uid() = user_id);

-- Playlist Items policies (scoped strictly to playlists owned by auth.uid())
drop policy if exists "playlist_items_select_own" on public.playlist_items;
create policy "playlist_items_select_own"
  on public.playlist_items for select
  to authenticated
  using (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_items.playlist_id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists "playlist_items_insert_own" on public.playlist_items;
create policy "playlist_items_insert_own"
  on public.playlist_items for insert
  to authenticated
  with check (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_items.playlist_id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists "playlist_items_update_own" on public.playlist_items;
create policy "playlist_items_update_own"
  on public.playlist_items for update
  to authenticated
  using (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_items.playlist_id
        and p.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_items.playlist_id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists "playlist_items_delete_own" on public.playlist_items;
create policy "playlist_items_delete_own"
  on public.playlist_items for delete
  to authenticated
  using (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_items.playlist_id
        and p.user_id = auth.uid()
    )
  );

-- User Preferences policies
drop policy if exists "prefs_select_own" on public.user_preferences;
create policy "prefs_select_own"
  on public.user_preferences for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "prefs_insert_own" on public.user_preferences;
create policy "prefs_insert_own"
  on public.user_preferences for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "prefs_update_own" on public.user_preferences;
create policy "prefs_update_own"
  on public.user_preferences for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Contact Messages policies (insert for everyone, read only own)
drop policy if exists "contact_insert_any" on public.contact_messages;
create policy "contact_insert_any"
  on public.contact_messages for insert
  to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

drop policy if exists "contact_select_own" on public.contact_messages;
create policy "contact_select_own"
  on public.contact_messages for select
  to authenticated
  using (auth.uid() = user_id);
