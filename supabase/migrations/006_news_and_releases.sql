-- WATCH AS: Automated Entertainment News Schema (Powered by GNews API v4)
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- Preserves all existing playlists, watch tracking, and user preference tables.
-- Row Level Security (RLS) is strictly enabled on every table.
-- Writes are performed exclusively by backend Edge Functions (service_role).

create extension if not exists pgcrypto;

-- ============================================================
-- 1. Entertainment News Articles
-- ============================================================
create table if not exists public.news_articles (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) >= 1),
  description text not null default '',
  image_url text,
  article_url text not null unique check (article_url ~* '^https?://'),
  source_name text not null default 'Unknown Source',
  category text not null default 'all' check (
    category in (
      'all',
      'bollywood',
      'hollywood',
      'ott',
      'anime',
      'upcoming_movies',
      'web_series',
      'trailers',
      'casting'
    )
  ),
  categories text[] not null default array['all']::text[],
  language text not null default 'en',
  country text,
  published_at timestamptz not null,
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_news_articles_published_at
  on public.news_articles(published_at desc);

create index if not exists idx_news_articles_category_published
  on public.news_articles(category, published_at desc);

create index if not exists idx_news_articles_categories_gin
  on public.news_articles using gin(categories);

-- Tracks per-category/page sync timestamps to protect GNews API quotas
create table if not exists public.news_sync_state (
  id text primary key,
  last_fetched_at timestamptz not null default now(),
  article_count integer not null default 0,
  last_error text
);

-- ============================================================
-- 2. Strict Privileges & Row Level Security (RLS)
-- Authenticated users can read cached news.
-- Only backend Edge Functions (service_role) write/update/prune rows.
-- ============================================================
grant usage on schema public to authenticated;

revoke all on table public.news_articles from anon;
revoke all on table public.news_sync_state from anon;

grant select on table public.news_articles to authenticated;
grant select on table public.news_sync_state to authenticated;

alter table public.news_articles enable row level security;
alter table public.news_sync_state enable row level security;

drop policy if exists "news_articles_select_authenticated" on public.news_articles;
create policy "news_articles_select_authenticated"
  on public.news_articles for select
  to authenticated
  using (true);

drop policy if exists "news_sync_state_select_authenticated" on public.news_sync_state;
create policy "news_sync_state_select_authenticated"
  on public.news_sync_state for select
  to authenticated
  using (true);

-- Refresh PostgREST schema cache so new tables are recognized immediately
notify pgrst, 'reload schema';

-- ============================================================
-- 3. OPTIONAL SCHEDULED JOB (pg_cron + pg_net)
-- Enable the pg_cron & pg_net extensions in Supabase Dashboard
-- (Database -> Extensions), replace <PROJECT_REF> and <CRON_SECRET>,
-- and run this statement once to automate news syncing every 45m:
--
-- select cron.schedule(
--   'watch-as-fetch-news-45m',
--   '*/45 * * * *',
--   $$
--   select net.http_post(
--     url := 'https://<PROJECT_REF>.supabase.co/functions/v1/fetch-news',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', '<CRON_SECRET>'
--     ),
--     body := '{"mode":"scheduled"}'::jsonb
--   );
--   $$
-- );
-- ============================================================
