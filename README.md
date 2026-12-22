# WATCH AS

A Funky, Glowing, Dimensional Movie And TV-Series Playlist Studio Built With React, Vite, TypeScript, Tailwind CSS, Framer Motion, `@dnd-kit`, Supabase, And TMDB.

Designed For Discovering Top And Upcoming Movies And TV Series, Watching Official Trailers On Desktop, Curating Personal Ranked Playlists, Tracking Individual Episodes, Viewing A Synced Watch Calendar, Getting Smart Recommendations, And Reading Live Entertainment News.

## Tech Stack

- **Frontend:** React 19, Vite, TypeScript, React Router (With Lazy Route Code Splitting)
- **Styling:** Tailwind CSS v4 + Custom 3D Glowing Cinema Design Tokens & Responsive Mobile Bottom Bar
- **Motion:** Framer Motion (Respects `prefers-reduced-motion`)
- **Drag And Drop:** `@dnd-kit/core` + `@dnd-kit/sortable` (Mouse, Touch, And Keyboard)
- **Backend & Auth:** Supabase (Email/Password Authentication + Postgres + Row Level Security)
- **Catalog Data:** The Movie Database (TMDB) API v3 Via Secure Server-Side Proxy
- **Entertainment News:** GNews API v4 Via Secure Server-Side Edge Function Proxy
- **Installable App:** Progressive Web App (PWA) With Clapperboard Icons, Manifest, And Offline Fallback

## Local Setup

1. Install Dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` To `.env` And Fill In Your Public Supabase Keys:
   ```bash
   cp .env.example .env
   ```
   On PowerShell:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Run The Development Server:
   ```bash
   npm run dev
   ```
4. Build For Production:
   ```bash
   npm run build
   ```
5. Run The Linter:
   ```bash
   npm run lint
   ```

## Supabase Setup

1. Create A New Project At [supabase.com](https://supabase.com).
2. Open **SQL Editor -> New Query** And Run These Migrations In Order:
   - `supabase/migrations/001_initial_schema.sql` — Creates `playlists`, `playlist_items`, `user_preferences`, `contact_messages`, `reorder_playlist_items`, And Strict RLS Policies.
   - `supabase/migrations/002_fix_grants.sql` — Grants Authenticated Role Privileges.
   - `supabase/migrations/003_ranked_and_watched.sql` — Adds Ranked Playlist Mode And Per-Item Watched Status.
   - `supabase/migrations/005_episode_tracker_and_calendar.sql` — Adds `episode_progress` And `movie_watch_logs` For Episode Tracking, Watch Dates, And Calendar Visibility Preferences.
   - `supabase/migrations/006_news_and_releases.sql` — Adds `news_articles` And `news_sync_state` For Cached Entertainment News.
3. Copy **Project URL** And **Anon Public Key** From **Project Settings -> API** Into `VITE_SUPABASE_URL` And `VITE_SUPABASE_ANON_KEY`.
   Never Place A `service_role` Key In Frontend Code Or `.env` Variables Prefixed With `VITE_`.

## TMDB API Setup (Via Supabase Edge Function Proxy)

TMDB Credentials Are **Never** Stored In Browser `VITE_*` Variables. All TMDB Requests Route Through `supabase/functions/tmdb-proxy/index.ts`, Which Authenticates Server-Side Using `TMDB_READ_TOKEN` (Or `TMDB_API_KEY`).

1. Sign Up At [themoviedb.org](https://www.themoviedb.org/) And Grab Your v4 Read Access Token (And Optional v3 API Key) In **Settings -> API**.
2. Copy `supabase/functions/.env.example` To `supabase/functions/.env` And Set:
   - `TMDB_READ_TOKEN=<your-v4-read-access-token>`
   - `TMDB_API_KEY=<optional-v3-fallback-key>`
   - `ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173` (Add Your Production Domain Too)
3. Log In, Link Your Project, Push Secrets, And Deploy The Proxy:
   ```powershell
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase secrets set --env-file supabase/functions/.env
   npx supabase functions deploy tmdb-proxy
   ```

> This Product Uses The TMDB API But Is Not Endorsed Or Certified By TMDB.

## Entertainment News Setup (GNews API v4)

GNews Credentials Are **Never** Exposed In Frontend Code. All News Fetches Route Through `supabase/functions/fetch-news/index.ts` (Or `/__news-proxy` In Local Vite Dev).

1. Create A Free API Key At [gnews.io](https://gnews.io/).
2. Add To `supabase/functions/.env` For Local Development:
   - `GNEWS_API_KEY=<your-gnews-api-key>`
   - `CRON_SECRET=<optional-random-secret-for-scheduled-sync>`
3. Push Secrets And Deploy The Function:
   ```powershell
   npx supabase secrets set --env-file supabase/functions/.env
   npx supabase functions deploy fetch-news
   ```

## Included Features

1. **Home Discovery Hub:** Top Movies, Top Series, Upcoming Movies, Upcoming Series, Animated Cinema Quotes, And Expandable FAQ Accordion.
2. **View More Details & Official Trailers:** Rich Compact Details Modal With Validated Official TMDB Trailers On Desktop (Hidden On Mobile For Clean Layout).
3. **Personal Ranked & Unranked Playlists:** Drag-And-Drop Ranking, Move Up/Down, Alpha/Date/Rank Sorting, Quick Add, Copy Formatted List, Random Title Picker (**Your Today's Pick**), And Confirmation Modals For Destructive Actions.
4. **Inline Watch Date & Calendar Visibility:** Clickable Watch Date Directly Beside Each Watched Title Plus A Compact Toggle To Show Or Hide Individual Titles Or Episodes From The Watch Calendar.
5. **Episode-By-Episode Tracker:** Track Individual Seasons And Episodes With Persistent Season Selection; Marking A Series Watched Marks All Episodes Automatically, And Deleting A Series From A Playlist Marks All Its Episodes And Seasons Unwatched.
6. **Watch Calendar:** Monthly Cinema Calendar And Chronological List View Automatically Synced With My Playlists (Uses `Asia/Kolkata` Local Dates).
7. **Movies & Series Suggestor:** Hybrid Recommendation Engine Using Genre, Language, Industry/Country, Cast, Director, Keywords, And Personal Watch Profile, Plus Full Actor And Director Filmography Search.
8. **Watch History & Statistics:** Lifetime Stats Aggregated From Playlists With Deduplicated Total Watchtime (Zero Double-Counting Between Tracked Episodes And Series Estimates).
9. **Entertainment News:** Live Categorized News Feed Inside Feature With Automatic Infinite Scrolling, Broken-Image Fallbacks, And Compact Top-Right Refresh Control.
10. **Installable PWA & Mobile Experience:** Custom Clapperboard App Icon, `manifest.webmanifest`, Offline Fallback Page, Safe Privacy-First Service Worker (Never Caches Auth, Supabase, Or API Proxies), And Native-Style Mobile Bottom Navigation Bar.
11. **Global Search Shortcut:** Press `Ctrl+K` / `Cmd+K` Anytime To Search Playlists And TMDB Titles.
12. **Quality & Security:** Delete-Only Toast Notifications, Consent-Gated UTM Tracking, Cookie Preferences Banner, Back-To-Top Button, Skip-To-Content Accessibility Link, And Floating Feedback Widget Backed By Supabase `contact_messages`.
