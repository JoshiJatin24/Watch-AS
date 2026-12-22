-- WATCH AS: Explicit role privileges fix for authenticated users
-- Run this in Supabase SQL Editor if playlist creation/reads return HTTP 401 (code 42501: permission denied).
-- NOTE: Row Level Security (RLS) remains STRICTLY ENABLED on every table.

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on table public.playlists to authenticated;
grant select, insert, update, delete on table public.playlist_items to authenticated;
grant select, insert, update on table public.user_preferences to authenticated;
grant insert on table public.contact_messages to anon, authenticated;
grant select on table public.contact_messages to authenticated;

-- Ensure RPC reorder function is executable by authenticated users
grant execute on function public.reorder_playlist_items(uuid, uuid[]) to authenticated;
