-- WATCH AS: Add Ranked/Unranked Playlist Option & Per-Item Watched Status
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- Row Level Security (RLS) remains strictly enabled on every table.

alter table public.playlists
  add column if not exists is_ranked boolean not null default true;

alter table public.playlist_items
  add column if not exists watched boolean not null default false;

-- Ensure privileges remain intact for authenticated users
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.playlists to authenticated;
grant select, insert, update, delete on table public.playlist_items to authenticated;
grant select, insert, update on table public.user_preferences to authenticated;
grant insert on table public.contact_messages to anon, authenticated;
grant select on table public.contact_messages to authenticated;
grant execute on function public.reorder_playlist_items(uuid, uuid[]) to authenticated;

-- Refresh PostgREST schema cache so new columns are recognized immediately
notify pgrst, 'reload schema';
