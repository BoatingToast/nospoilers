# NoSpoilers

Movie discovery platform — find films you'll love without spoilers.

**Stack:** Next.js 16 · TypeScript · Tailwind CSS · Prisma · PostgreSQL · NextAuth · TMDb API

---

## Prerequisites

- Node.js 20.9+
- PostgreSQL running locally (or a connection string from Neon, Supabase, Railway, etc.)
- TMDb API key — free at https://www.themoviedb.org/settings/api
- Supabase project for creator movie uploads

---

## Setup

### 1. Clone & install

```bash
cd nospoilers
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Open `.env` and fill in:

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `NEXTAUTH_URL` | `http://localhost:3000` for local dev |
| `SITE_URL` | Canonical public origin; defaults to `https://www.nospoilers.xyz` |
| `GOOGLE_SITE_VERIFICATION` | Optional Search Console HTML verification token (the tag's `content` value) |
| `NEXTAUTH_SECRET` | Run `openssl rand -base64 32` to generate |
| `TMDB_API_KEY` | From your TMDb account settings |
| `TMDB_ACCESS_TOKEN` | Read Access Token from TMDb (preferred over API key) |
| `OPENAI_API_KEY` | Optional, server-only; enables model-assisted evidence selection for Lumi and Where Was I? |
| `OPENAI_DAILY_REQUEST_LIMIT` | Shared maximum provider requests per 24-hour window (default 10,000) |
| `OPENAI_MAX_CONCURRENT_REQUESTS` | Per-instance simultaneous provider requests (default 4) |
| `WHERE_WAS_I_MODEL` | Optional Responses API model for evidence selection; defaults to `gpt-4o-mini` |
| `WHERE_WAS_I_INPUT_COST_PER_MILLION` | Optional current input-token price for answer cost telemetry |
| `WHERE_WAS_I_OUTPUT_COST_PER_MILLION` | Optional current output-token price for answer cost telemetry |
| `SUPABASE_URL` | Server-side Supabase project URL for movie storage (also accepts the existing `NEXT_PUBLIC_SUPABASE_URL`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key used to issue secure upload tokens |
| `NEXT_PUBLIC_SUPABASE_URL` | Optional Supabase project URL for realtime Spoiler Zone updates |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Optional public anon key for realtime updates; movie uploads do not require it |
| `CRON_SECRET` | Separate random secret used for scheduled cleanup, learning and daily Lumi Radar checks |

Profile pictures are stored in the existing PostgreSQL database. The app creates
the private Supabase `movie-uploads` bucket automatically when a creator starts
their first movie upload; access to video bytes must use signed URLs.

For a deployed app, set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the
hosting project's environment settings for each environment that should support
uploads, then redeploy. A database connection alone does not provide movie
storage. Keep the service-role key server-only; never prefix it with
`NEXT_PUBLIC_`. The browser uploads directly to the single-file signed URL
returned by the authenticated upload API, so movie bytes do not pass through the
app's request body limit. The API verifies the stored file before marking it ready.

The storage project's file-size limit must support the advertised 1 GB maximum;
the private bucket cannot override a lower project-wide limit. If storage is not
configured, the upload dialog reports unavailability before requesting a file.

### 3. Set up the database

```bash
# Create a development migration after changing the Prisma schema
npm run db:migrate

# Apply committed migrations in production
npm run db:deploy
```

### 4. Run locally

```bash
npm run dev
```

Open http://localhost:3000. Run `npm run check:backend` or check `/api/health` for database readiness if sign-in or other member functionality is unavailable.

See [the backend scaling and reliability audit](docs/backend-audit.md) for deployment checks, connection pooling, AI request limits, and the remaining scale-out work.

### Where Was I? demo

Apply the committed migration and ingest the explicitly fictional six-episode
demo before opening `/where-was-i`:

```bash
npm run db:deploy
npm run ingest:where-was-i
npm run dev
```

The feature works without an AI key using its deterministic extractive fallback.
With `OPENAI_API_KEY` set, the Responses API can select only from evidence that
the server already filtered to the authenticated viewer's Plot Passport
checkpoint; the server validates those IDs and renders the stored evidence text.
See [`docs/where-was-i.md`](docs/where-was-i.md) for the threat model, ingestion
format, rollback behavior, and demo script.

### Film graph and recommendations

Recommendations use a film graph built from open data. The built file ships in
`data/film-graph`, so nothing is needed to run the app. See
[`docs/film-graph.md`](docs/film-graph.md) to rebuild it and
[`docs/recommendation-engine.md`](docs/recommendation-engine.md) for how ranking
and learning work.

### Chrome extension

The standalone NoSpoilers Shield extension lives in [`extension/`](extension/README.md).
It classifies page content on-device and hides likely spoilers for a user-managed
movie/show list. No NoSpoilers backend or API key is required.

To try it locally, open `chrome://extensions`, enable **Developer mode**, choose
**Load unpacked**, and select the `extension` directory.

---

## Project Structure

```
nospoilers/
├── app/
│   ├── (auth)/            # Login & register pages
│   │   ├── login/
│   │   └── register/
│   ├── (dashboard)/       # Protected dashboard
│   │   └── dashboard/
│   ├── api/
│   │   ├── auth/          # NextAuth + register endpoint
│   │   └── movies/        # Movie search & detail endpoints
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx           # Landing page
├── components/
│   ├── ui/                # Button, Input, MovieCard
│   ├── landing/           # Navbar, Hero, SearchBar, FeaturedMovies
│   ├── dashboard/         # WelcomeSection, FavoriteMovies, MovieDNA
│   └── providers/         # SessionProvider
├── lib/
│   ├── auth.ts            # NextAuth config
│   ├── db.ts              # Prisma client singleton
│   └── utils.ts           # Helpers (cn, tmdbImageUrl, etc.)
├── services/
│   └── tmdb.ts            # TMDb API service layer
├── types/
│   └── index.ts           # Shared TypeScript types
├── prisma/
│   └── schema.prisma      # Database schema
└── middleware.ts           # Route protection
```

---

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start dev server at localhost:3000 |
| `npm run build` | Production build |
| `npm run lint` | Run the Next.js and TypeScript ESLint rules |
| `npm run typecheck` | Check TypeScript without emitting files |
| `npm run check` | Run lint, typecheck, unit tests, and a production build |
| `npm run start` | Start production server |
| `npm run db:push` | Sync Prisma schema to database (no migration file) |
| `npm run db:migrate` | Create & run a migration |
| `npm run db:deploy` | Apply committed migrations without creating new ones |
| `npm run db:studio` | Open Prisma Studio at localhost:5555 |
| `npm run db:generate` | Regenerate Prisma client after schema changes |
| `npm run ingest:where-was-i` | Validate and ingest the original Where Was I? demo corpus |
| `npm run eval:where-was-i` | Run the deterministic adversarial leakage/usefulness evaluation |
| `npm run test:where-was-i` | Run Where Was I? boundary and cache-isolation unit tests |
| `npm run eval:recommender` | Replay viewing histories through the ranking engine; see `docs/recommendation-engine.md` |
| `npm run test:e2e` | Run hermetic Playwright journeys in desktop and mobile Chromium |
| `npm run test:e2e:ui` | Open Playwright's interactive test runner |
| `npm run test:extension` | Run the extension classifier and manifest tests |
| `npm run test:unit` | Run all application and extension unit tests |
| `npm run test:audience` | Validate Audience Engine access policy, consent, data contracts, and analytics |
| `npm run test:audience:integration` | Run authenticated HTTP checks against an explicitly isolated local test database |
| `npm run admin:provision` | Grant the reserved administrator account access; see the Audience Engine guide for first-time setup |
| `npm run package:extension` | Validate and package the Chrome Web Store upload ZIP |

---

## API Routes

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/movies/search?q=query` | Search TMDb movies |
| `GET` | `/api/movies/search` | Trending movies (no query) |
| `GET` | `/api/movies/[id]` | Movie detail by TMDb ID |
| `POST` | `/api/auth/register` | Create new user |
| `POST` | `/api/auth/[...nextauth]` | NextAuth sign in/out |

### End-to-end tests

Install Chromium once with `npx playwright install chromium`, then run
`npm run test:e2e`. The suite starts NoSpoilers and a local TMDb fixture server,
so it does not need a real TMDb key or database. Set `E2E_BASE_URL` to run the
same journeys against an already-running environment instead.

### CI and production releases

Require the `validate` check on `main`. It combines the dependency audit, lint,
type checks, unit tests and production integration job. CI replays migrations
on clean PostgreSQL and rejects edits to existing migrations. When a PR adds
migrations, CI also upgrades a database built from the PR base. Both databases
must match the Prisma schema. The backend and audience suites use separate
databases. Playwright runs against the production build with local TMDb fixtures.

Vercel Git builds for production on `main` run `scripts/deploy-lumi.mjs` after the Next.js build.
It applies pending Lumi memory and Radar migrations if no unrelated migrations are pending, using
`MIGRATION_DATABASE_URL` if available or the production `DATABASE_URL`. The health
probe checks the Lumi memory and proposal tables. Preview builds skip this step.

To switch to GitHub Actions production delivery after a successful push to `main`:

1. In the GitHub `production` environment, add secrets `VERCEL_TOKEN` and
   `MIGRATION_DATABASE_URL` (the direct PostgreSQL connection for the same
   database the production app uses). Set environment variables `VERCEL_ORG_ID`,
   `VERCEL_PROJECT_ID` and `PRODUCTION_URL` (canonical origin without a trailing slash).
2. Disable Vercel's automatic Git deployment for `main` only, keeping PR previews
   enabled. Set the GitHub repository variable `DEPLOY_PRODUCTION` to `true`.
3. On the next main push, Actions stages the Vercel production build, checks
   the commit is current, applies pending migrations, promotes the build and
   probes `/api/health`. Keep migrations compatible with the prior release,
   which serves traffic during migration and may need to serve after rollback.
   A failed readiness probe reports a failed release after promotion.

### Audience Engine

Open `/creator/audience` to create a study, compare up to three text or private
video previews, and inspect audience response, recruitment sources, preference
cohorts, and uncertainty. Use the same stable work ID across repeat studies.
Viewers consent at `/audience/[code]`, with a separate optional choice for shared
research datasets; they can correct feedback or withdraw their participation.

`/admin` is the platform workspace, restricted to `emoon0108@gmail.com` with an
explicit database grant. See [`docs/platform-admin.md`](docs/platform-admin.md).
Its Audience research section, `/admin/research`, includes product-direction signals, data-contract checks, quality review,
event exploration, dataset versioning, and audit records. Run `npm run db:deploy`
before using the feature. Text studies and analytics need no AI-provider key.
See [`docs/audience-engine.md`](docs/audience-engine.md) for setup, administrator
provisioning, measurement limits, and verification.

### Film blog

Apply the blog migration with `npm run db:deploy` and refresh the client with
`npm run db:generate`. Open `/blog` to browse or filter by format. A signed-in
member can choose a template at `/blog/write` and reopen drafts at `/blog/studio`.
Drafts autosave after typing stops. Film links use the existing TMDb search.

Review the preview before publishing. The title and introduction are public,
including in social previews. A spoiler toggle hides the entire section until
the reader expands it. These sections are present in the public HTML. Unpublish
withdraws the public copy while retaining the draft. Deletion removes both.
Publishing uses a revision check to protect edits made in another window.

### Screening features

Run `npm run db:generate` and `npm run db:deploy` before starting the updated server.
The screening migration adds optional fields and empty defaults for old studies and rooms.

- Discover includes a hand-picked family shelf. The content flags are editorial. Update the flags and parental review links together when adding a film.
- In a Movie Night lobby, the host can pass trailer selection around the room. The official trailer stays hidden until each participant chooses to reveal it. Playback is local.
- Video studies accept up to 30 optional marks with feedback. A creator sees a reaction only when five accepted viewers marked it in the same ten seconds of the same cut. Corrections restart review. Withdrawal removes the marks.
- In Theater, creators can schedule finished shorts of up to 20 minutes. The lineup groups up to three scheduled screenings by theme over the next seven days, leaving 1–20 minutes for ratings and seat changes. The AI label is creator-declared.
- In the premiere form, select a completed upload and expand English captions. A plain WebVTT track works without a provider. The room displays active captions or the last four completed lines at the current playhead. Caption access follows the private video stream’s seat and time checks.

For optional English drafts, set the four server-side `MUX_` values in
`.env.example` using a Mux Video read/write token and a signing key. Store the
private key as base64-encoded PEM. The creator starts generation explicitly,
checks the draft, edits it and saves or discards it. Keep the existing
`/api/cron/cleanup-movie-uploads` job enabled to remove abandoned copies.
Verify with an authorized test clip before enabling paid generation.

### NoSpoilers Theater

Open `/theater` to spawn in the first-person multiplex lobby. Use arrow keys or
WASD to walk, drag to look around, and press **E** or **Enter theater** at a door.
The on-screen direction buttons support touch devices. Eight rooms are available;
empty rooms can be explored without signing in, and Showtimes provides direct
access to premieres. `/theater/preview` opens an empty screening room.

Approved Pro preview accounts can schedule a completed Creator Studio upload at
`/theater/new`. The form checks browser playback and reads its runtime, accepts a
film or trailer, and stores the scheduled time in UTC. Optional promotions appear
in the lobby Showtimes panel; these are included preview placements, not external
paid ad campaigns. Creator access and upload ownership are checked on the server.

Apply the `20260906000000_nospoilers_theater` migration with `npm run db:deploy`
before enabling premieres. Theater uses the existing private Supabase upload
bucket and server-only signed URLs. A viewer only receives a stream URL after
reserving a seat and while the scheduled premiere is live. All viewers synchronize
to the server's start time, including late arrivals. Rooms poll every five seconds
and show the saved Pro avatar of each present attendee; reservations survive
reconnects, and presence expires after 45 seconds away.

Creators get a 3D room overview and aggregate ratings. After playback, attendees
must submit a 1–5 star rating to finish the screening or join another premiere.
The requirement is persisted in the database and survives reloads; it does not
prevent closing the browser. The experience supports desktop and touch navigation,
fullscreen, and a flat video fallback, but does not implement WebXR headset mode.

Theater policy tests are included in `npm run test:unit`. Run the browser journeys
with `npm run test:e2e -- e2e/theater.spec.ts`.

---

## TMDb Note

If you have a **Read Access Token** (Bearer token), set `TMDB_ACCESS_TOKEN`.
If you only have an **API key**, set `TMDB_API_KEY` — the service layer handles both automatically.

## Search indexing and SEO

Public movie and actor pages have individual canonical URLs, descriptions, and
social previews. The homepage identifies NoSpoilers with WebSite and Organization
structured data; movie pages describe only visible film facts and breadcrumbs.
Movie descriptions omit plot summaries and taglines. `/movie-recommendations`
provides a public guide to discovery, Movie DNA, and spoiler controls.

`/sitemap.xml` refreshes hourly and includes the main public pages and a deduplicated
set of movies from the trending, popular, top-rated, and now-playing catalogs.
It remains available if a catalog fails, and excludes accounts, internal search,
and private member tools. `/robots.txt` advertises it. Account and internal search
routes send `X-Robots-Tag: noindex, follow`; crawling stays allowed so search
engines can read that directive. Vercel non-production deployments send noindex
for all routes. Canonicals always use `SITE_URL`, independent of the auth URL.

After deploying:

1. Verify the URL-prefix property `https://www.nospoilers.xyz/` in Google Search
   Console using the included `public/googlec5f614f004ed0fab.html` file. Keep this
   file deployed after verification to retain ownership. Alternatively, verify
   the `nospoilers.xyz` domain property using DNS, or set
   `GOOGLE_SITE_VERIFICATION` to a Search Console HTML tag token before rebuilding.
2. Submit `https://www.nospoilers.xyz/sitemap.xml` in Search Console.
3. Inspect the homepage, `/discover`, `/movie-recommendations`, and a movie URL.
   Check the rendered page and request indexing for those representative pages.
4. Validate the homepage and movie structured data with Google's Rich Results
   Test or Schema.org's validator. Movie facts alone do not guarantee a rich result.
5. Monitor indexed pages, impressions, clicks, and query positions. Start with
   branded queries, spoiler-free movie recommendations, and specific film titles.
   Add useful original guides and earn relevant links over time; technical SEO
   does not guarantee a first-place ranking for broad queries such as “movies.”

Reference: [Google's SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide)
and [sitemap submission guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap).

Verification: `npm run test:unit` includes SEO parsing and spoiler-safety checks;
`npm run test:e2e -- e2e/seo.spec.ts --project=desktop-chromium` checks crawler HTML,
canonicals, structured data, sitemap, noindex headers, missing movies, and the
social preview using the local TMDb fixtures.
