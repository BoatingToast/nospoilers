# Backend scaling and reliability audit

NoSpoilers uses a Next.js application with PostgreSQL/Prisma, NextAuth credentials, TMDb, Supabase object storage and optional OpenAI calls. The application can continue to use these service and domain boundaries while its traffic and feature set grow. The critical constraints today are database availability, expensive reads, concurrent mutations, provider capacity, and work that must finish inside serverless request lifetimes.

## Implemented improvements

| Area | Previous failure or scaling issue | Change |
| --- | --- | --- |
| Authentication | Local PostgreSQL unavailable, login presented infrastructure errors as wrong passwords, session updates accepted client-supplied profile claims | Consistent server-owned claims, targeted account reads, bounded credentials, comparable password work for unknown users, safe callback redirects, distinct availability errors and registration conflict handling. A readiness endpoint and local diagnostic identify database configuration failures. |
| Database | Several high-traffic relationship, chronological, vote and cleanup queries lacked covering indexes. A historical index name drifted from the schema. | Additive migration for the observed query paths and explicit mapping of the existing database index. Shared Prisma client within each process, with opt-in SQL logs. |
| Social | Activity feeds and user search loaded full relationship graphs. Friends ignored its page size, and follower pagination could skip records. | Database-side relationship/privacy filtering and keyset pagination for all three social lists. Enrichment is limited to the selected page, including alphabetical and taste-match sorting. |
| Statistics | XP, rating stats and recommendation accuracy transferred entire histories; watchlist counts used four independent queries. | SQL aggregates, grouped counts and bounded top/recent projections. Collections now report the full movie count while rendering small poster previews. |
| Spoiler Zones | Initial feed read older messages, fetched again, and separately counted the entire history. Pagination was inconsistent and memberships issued two queries per movie. | One bounded message-page query with stable sort keys, batched membership and popularity queries, transactions around message votes. |
| Write consistency | Concurrent collection votes could leave cached totals incorrect. Duplicate import commits could both apply. Upload cleanup could delete storage just as finalization published a movie. | Collection mutations serialize on the collection row, message vote state and score update in one transaction, import status claims roll back with failed writes, streamed ZIP expansion is bounded, and the upload state machine claims pending rows before deletion. |
| TMDb | Every caller could send overlapping upstream requests with no central deadline or concurrency control. | Canonical query keys, in-flight coalescing, a bounded instance queue, eight-second network deadline and existing Next data-cache TTLs. Metadata and keywords are fetched together. |
| Recommendation requests | Curated picks could issue 22 list requests plus 40 detail lookups per mood change; missing mood parameters were interpreted as minimum intensity/runtime/adventure. Persona galleries fetched the same favorite results twice. | Bounded shared catalog cache for hot sources, neutral omitted mood values, 12 unique runtime enrichments with classic coverage, separate runtime cache and in-instance coalescing for legacy generation. Personalized ranking and feedback exclusions use current user data on each request. |
| AI | Three independent OpenAI transports lacked a shared admission limit and consistently structured usage telemetry. | Shared server-only Responses gateway with bounded request/output size, per-instance concurrency, a database-backed global request budget, per-call deadlines, short provider-error cooldown, no automatic paid retries and privacy-preserving token/latency logs. Existing deterministic fallbacks and evidence validation remain part of each feature. |
| Delivery | CI built and ran unit tests, but did not perform real credentials/session or concurrency checks against the production build. | Production-mode HTTP regression suite using disposable PostgreSQL and a local TMDb fixture, migration-drift check, build cache, readiness check and failure logs. |

## Running and diagnosing the backend

```sh
npm run check:backend
npm run db:deploy
npm run dev
```

Run the migration command only against the intended database. The diagnostic checks connection availability and the essential auth schema and reports missing catalog/AI configuration without printing secrets. The HTTP GET `/api/health` returns 200 when the database and user table are reachable, or 503 while unavailable. It is suitable for readiness checks. The authenticated feature smoke tests verify the remaining critical schema and request paths.

During this audit the configured local database port, 54340, was unreachable. The already-running PostgreSQL cluster on 54329 did not contain the configured `nospoilers` database. A separate disposable PostgreSQL cluster accepted every migration, and the actual NextAuth registration, credential-login, session-cookie, and protected APIs succeeded there. Restoring an existing local account requires recovering the original database or its intended connection settings. Public auth endpoints on the deployed website responded, but account-specific deployed login and its database configuration require deployment logs or a failing credential-session trace.

### Deployment order

1. Confirm the deployment has the intended PostgreSQL connection, a stable `NEXTAUTH_SECRET`, and the correct canonical `NEXTAUTH_URL` for that environment. Check TMDb credentials and configure storage or AI only for environments that use those integrations.
2. Run `npm run db:deploy` against the intended database using a direct migration connection, if the managed database offers separate pooled and direct URLs. The additional index migration preserves existing rows. Schedule the index creation around peak traffic when tables are large because ordinary PostgreSQL index creation can hold write-blocking locks.
3. Build and deploy the application. Check readiness, new registration, real sign-in, protected member data, spoiler-zone pagination, and the AI fallback when the provider is unavailable.
4. Monitor database connection saturation, slow queries, provider errors, token usage, and server request errors. The CI database and fixture credentials are for automated tests.

### Connection pooling and multi-instance deployment

Use the database provider's transaction pooler for runtime traffic when deploying many serverless instances, with its Prisma-compatible connection parameters. Keep migrations on the direct connection. Budget database connections across the maximum number of active application instances, workers and administrative processes. Avoid opening a Prisma client per route or per request. Tune connection limits and pool timeouts against the provider's actual connection allowance.

The local Prisma singleton, hot recommendation catalog cache, and TMDb/AI concurrency counters are process-local. The configured Next data cache and PostgreSQL-backed request budgets provide the existing cross-instance coordination. Multi-instance self-hosting requires configuring a shared Next cache implementation and deployment invalidation strategy. On Vercel, use the platform's managed caching behavior.

## Recommendation call budget

Curated picks use favorite, positively rated, previously liked, genre, and classic catalog sources. The cold-path maximum is 22 list requests and 12 runtime lookups when the member has a saved runtime preference or actively selects a non-neutral runtime mood. With a neutral runtime mood and no saved preference, runtime hydration issues zero detail calls. Source responses are reused for five minutes in a bounded 256-entry per-instance cache. Individual runtime values are reused for up to 24 hours in a bounded 2,048-entry cache. The existing Next fetch cache handles public catalog reuse across instances. For repeated mood changes, current preference and feedback rows are read and scored against the reusable candidate data. Personalized responses carry private no-store headers so account switches and fresh feedback receive current results.

Persona generation uses one recommendations/similar pair per favorite and reuses these results for its trait shelf. Stored recommendation pagination now selects feedback with the page and runs count and page reads concurrently. Overlapping refreshes for one user share the active generation within each app instance. The next step when production volume justifies it is a durable precomputed recommendation read model and refresh queue to move expensive cold-path work out of user-facing requests.

## AI request gateway

New synchronous AI features should use `lib/openai-responses.ts` and supply a feature name, model, instructions, input, output-token ceiling and deadline. Keep feature-specific validation and fallback behavior in the feature service. The gateway returns null when the provider is unavailable, admission limits are reached or output is incomplete.

| Setting | Default | Purpose |
| --- | ---: | --- |
| `OPENAI_DAILY_REQUEST_LIMIT` | 10,000 | Shared provider request budget over a 24-hour fixed window |
| `OPENAI_MAX_CONCURRENT_REQUESTS` | 4 | Simultaneous paid provider calls allowed per application instance |
| Gateway payload ceiling | 64 KiB | Bound the serialized request sent to the provider |
| Gateway output ceiling | 4,096 tokens | Bound generated tokens per synchronous call; existing features use lower limits |

Set the daily budget to match the project's acceptable spend and expected traffic. Request counts bound the number of provider calls. Token pricing and input sizes vary by feature and model, so collect the emitted input/output token counts to manage actual spend. The gateway declines paid requests if the database budget cannot be checked. Provider errors trigger a short local cooldown, and the caller receives its existing fallback or availability response.

## Next architectural milestones

These require production workload measurements or coordinated infrastructure provisioning.

- **Durable background work.** Recommendation refreshes, import matching/commit, rating metadata hydration, DNA rebuilds, large audience exports and future AI inference jobs still run synchronously. Introduce a database-backed transactional outbox and managed job workers with idempotency keys, leases, retries, dead-letter handling and cancellation. Return progress or stale data to users while workers complete expensive processing. The queue should share the database connection budget and AI admission controls.
- **Distributed cache and rate limits.** At substantially higher request volume, install a managed Redis-compatible cache for short-lived hot catalog data, multi-instance request coalescing, low-cost distributed token buckets, and coordination. Retain PostgreSQL for durable domain state and authoritative permissions.
- **Search and feed scale.** Current substring search and taste-ranked social queries can still scan large candidate sets inside PostgreSQL. Use measured query plans and production cardinalities to choose trigram indexes or a dedicated search service. For exceptionally large follows/feeds, maintain ranked read models and precomputed counters; update them through durable events with reconciliation.
- **Large media and online presence.** Supabase already receives video bytes directly. Move frequently read avatar binaries out of PostgreSQL through a compatibility migration, use CDN-backed object storage, and establish asynchronous transcoding/moderation for creator video. Replace repeated polling with authenticated, resumable realtime delivery for high-concurrency live rooms.
- **Operational visibility.** Connect request-error, database, and AI usage signals to the hosting platform's observability and alerting. Establish request latency/error SLOs, test backup restores, monitor index bloat, and exercise representative load in a separate environment. Validate capacity against real traffic and data distributions before promising a throughput target.

## Verification

The isolated PostgreSQL migration chain and schema drift check passed. The production build passed, and the new HTTP integration suite exercised registration, live credential authentication, server-owned JWT claims, rating aggregates, malformed pagination, feed privacy, every social-list sort, concurrent collection and message votes, and spoiler-zone pagination with equal timestamps. Unit tests passed (140), including bounded input, ZIP stream, catalog cache, default mood, and runtime shortlist regressions. The later AI transport and input-validation changes were checked with TypeScript; live model calls require a configured key and were not executed as part of the audit.
