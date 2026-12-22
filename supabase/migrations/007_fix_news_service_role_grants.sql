-- WATCH AS: Fix service_role table privileges for Entertainment News caching
-- Safe to run multiple times (idempotent).
-- Strictly preserves Row Level Security (RLS) and read-only client access.
-- Grants NO write privileges to anon or authenticated users.

-- 1. Ensure service_role can access the public schema
grant usage on schema public to service_role;

-- 2. Grant required least-privilege table access to service_role (Edge Functions only)
--    fetch-news performs SELECT, INSERT, UPDATE (upsert), and DELETE (retention cleanup) on news_articles
--    fetch-news performs SELECT, INSERT, and UPDATE (upsert) on news_sync_state
grant select, insert, update, delete on table public.news_articles to service_role;
grant select, insert, update on table public.news_sync_state to service_role;

-- 3. Explicitly ensure anon and authenticated have ZERO write privileges
revoke all on table public.news_articles from anon;
revoke all on table public.news_sync_state from anon;
revoke insert, update, delete on table public.news_articles from authenticated;
revoke insert, update, delete on table public.news_sync_state from authenticated;
grant select on table public.news_articles to authenticated;
grant select on table public.news_sync_state to authenticated;

-- 4. Ensure Row Level Security remains strictly enabled
alter table public.news_articles enable row level security;
alter table public.news_sync_state enable row level security;

-- 5. Refresh PostgREST schema cache
notify pgrst, 'reload schema';
