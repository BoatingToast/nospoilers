import { sharedReport } from '@/lib/shared-report'
import { Prisma } from '@prisma/client'
import { prisma, reporting } from '@/lib/db'
import { fillDays, type AdminRange } from '@/lib/admin-range'

/** Every deliberate member action, from the records the product already keeps. */
const MEMBER_ACTIONS = Prisma.sql`(
  SELECT "userId", "createdAt" AS at, 'rating' AS kind FROM "MovieRating"
  UNION ALL SELECT "userId", "addedAt", 'save' AS kind FROM "WatchlistItem"
  UNION ALL SELECT "userId", "createdAt", 'post' AS kind FROM "Review"
  UNION ALL SELECT "userId", "createdAt", 'post' AS kind FROM "SpoilerZoneMessage" WHERE NOT "isDeleted"
  UNION ALL SELECT "userId", "createdAt", 'other' AS kind FROM "Collection"
  UNION ALL SELECT "userId", "createdAt", 'other' AS kind FROM "RecommendationFeedback"
  UNION ALL SELECT "userId", "joinedAt", 'other' AS kind FROM "MovieNightRoomParticipant" WHERE "userId" IS NOT NULL
  UNION ALL SELECT "followerId", "createdAt", 'other' AS kind FROM "UserFollow"
)`

const SERIES = {
  signups: 'New members', active: 'Active members', visits: 'Visits', titleViews: 'Film page views',
  ratings: 'Ratings', watchlist: 'Watchlist saves', searches: 'Searches', community: 'Reviews and messages',
}

type Metrics = Record<keyof typeof SERIES, number>
type Period = { day: string | null; current: boolean }

// Each source is read once. A period subtotal counts a returning person only once.
async function loadOverview({ since, previousSince, days }: AdminRange) {
  const [actions, usage] = await Promise.all([
    reporting.$queryRaw<Array<Period & Pick<Metrics, 'signups' | 'active' | 'ratings' | 'watchlist' | 'community'>>>`
      SELECT at::date::text AS day, at >= ${since} AS current,
        count(*) FILTER (WHERE kind = 'signup')::int AS signups,
        count(DISTINCT "userId")::int AS active,
        count(*) FILTER (WHERE kind = 'rating')::int AS ratings,
        count(*) FILTER (WHERE kind = 'save')::int AS watchlist,
        count(*) FILTER (WHERE kind = 'post')::int AS community
      FROM (
        SELECT NULL::text AS "userId", "createdAt" AS at, 'signup' AS kind FROM "User"
        UNION ALL SELECT * FROM ${MEMBER_ACTIONS} actions
      ) source WHERE at >= ${previousSince}
      GROUP BY GROUPING SETS ((2, 1), (2))`,
    reporting.$queryRaw<Array<Period & Pick<Metrics, 'visits' | 'titleViews' | 'searches'>>>`
      SELECT "createdAt"::date::text AS day, "createdAt" >= ${since} AS current,
        count(DISTINCT "visitId")::int AS visits,
        count(*) FILTER (WHERE name = 'page_view' AND "tmdbId" IS NOT NULL)::int AS "titleViews",
        count(*) FILTER (WHERE name = 'search')::int AS searches
      FROM "UsageEvent" WHERE "createdAt" >= ${previousSince}
      GROUP BY GROUPING SETS ((2, 1), (2))`,
  ])
  return (Object.keys(SERIES) as Array<keyof Metrics>).map(key => {
    const rows: Array<Period & Partial<Metrics>> = [...actions, ...usage]
    const daily = rows.flatMap(row => row.day && row[key] !== undefined ? [{ day: row.day, value: row[key] }] : [])
    const total = (current: boolean) => rows.find(row => !row.day && row.current === current && key in row)?.[key] ?? 0
    const previous = fillDays(daily, previousSince, days)
    return {
      key, label: SERIES[key], total: total(true), previousTotal: total(false),
      points: fillDays(daily, since, days).map((point, i) => ({ ...point, previous: previous[i].value })),
    }
  })
}

export const overviewSeries = sharedReport(loadOverview)
export type OverviewSeries = Awaited<ReturnType<typeof overviewSeries>>

/** Follows members who joined in the window through their first week. */
export const activationFunnel = sharedReport(loadActivationFunnel)

async function loadActivationFunnel({ since }: AdminRange) {
  const [row] = await reporting.$queryRaw<Array<Record<'joined' | 'onboarded' | 'acted' | 'returned', number>>>`
    WITH joined AS (SELECT id, "createdAt", "onboardingCompleted" FROM "User" WHERE "createdAt" >= ${since}),
    acts AS (
      SELECT j.id, bool_or(true) AS acted, bool_or(a.at >= j."createdAt" + interval '1 day') AS returned
      FROM joined j JOIN ${MEMBER_ACTIONS} a ON a."userId" = j.id AND a.at < j."createdAt" + interval '7 days'
      GROUP BY j.id
    )
    SELECT count(*)::int AS joined, (count(*) FILTER (WHERE j."onboardingCompleted"))::int AS onboarded,
      count(acts.id)::int AS acted, (count(*) FILTER (WHERE acts.returned))::int AS returned
    FROM joined j LEFT JOIN acts ON acts.id = j.id`
  return row
}

export interface TitleDemand {
  tmdbId: number
  title: string
  posterPath: string | null
  views: number
  clicks: number
  trailers: number
  providers: number
  saves: number
  ratings: number
  averageScore: number | null
  reviews: number
  demand: number
}

/** What people want to watch. Intent signals weigh more than a page view. */
const topTitles = sharedReport((range) => loadTitleDemand(range, 100))
const overviewTitles = sharedReport((range) => loadTitleDemand(range, 8))

export function titleDemand(range: AdminRange, take = 100) {
  if (take === 100) return topTitles(range)
  return take === 8 ? overviewTitles(range) : loadTitleDemand(range, take)
}

async function loadTitleDemand({ since }: AdminRange, take: number) {
  return reporting.$queryRaw<TitleDemand[]>`
    WITH signals AS (
      SELECT "tmdbId", NULL::text AS title, NULL::text AS poster,
        (name = 'page_view')::int AS views, (name = 'title_click')::int AS clicks,
        (name = 'trailer_play')::int AS trailers, (name IN ('providers_open', 'provider_click'))::int AS providers,
        0 AS saves, 0 AS ratings, NULL::int AS score, 0 AS reviews
      FROM "UsageEvent" WHERE "tmdbId" IS NOT NULL AND "createdAt" >= ${since}
        AND name IN ('page_view', 'title_click', 'trailer_play', 'providers_open', 'provider_click')
      UNION ALL SELECT "tmdbId", title, "posterPath", 0,0,0,0, 1, 0, NULL, 0 FROM "WatchlistItem" WHERE "addedAt" >= ${since}
      UNION ALL SELECT "tmdbId", title, "posterPath", 0,0,0,0, 0, 1, score, 0 FROM "MovieRating" WHERE "createdAt" >= ${since}
      UNION ALL SELECT "tmdbId", "movieTitle", NULL, 0,0,0,0, 0, 0, NULL, 1 FROM "Review" WHERE "createdAt" >= ${since}
    ), totals AS (
      SELECT "tmdbId", max(title) AS title, max(poster) AS poster, sum(views)::int AS views, sum(clicks)::int AS clicks,
        sum(trailers)::int AS trailers, sum(providers)::int AS providers, sum(saves)::int AS saves,
        sum(ratings)::int AS ratings, avg(score)::float AS "averageScore", sum(reviews)::int AS reviews
      FROM signals GROUP BY "tmdbId"
    )
    SELECT t."tmdbId", coalesce(c.title, t.title, 'Film ' || t."tmdbId") AS title, coalesce(c."posterPath", t.poster) AS "posterPath",
      t.views, t.clicks, t.trailers, t.providers, t.saves, t.ratings, t."averageScore", t.reviews,
      (t.views + 2 * t.trailers + 3 * t.providers + 4 * t.saves + 4 * t.ratings + 5 * t.reviews)::int AS demand
    FROM totals t LEFT JOIN "CatalogTitle" c ON c."mediaType" = 'movie' AND c."tmdbId" = t."tmdbId"
    ORDER BY demand DESC, t."tmdbId" LIMIT ${take}`
}

export const MEMBERS_PER_PAGE = 50
export async function memberList(search: string, page: number) {
  const where: Prisma.UserWhereInput = search
    ? { OR: [
        { email: { contains: search, mode: 'insensitive' } },
        { username: { contains: search, mode: 'insensitive' } },
      ] }
    : {}
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MEMBERS_PER_PAGE, skip: (page - 1) * MEMBERS_PER_PAGE,
      select: {
        id: true, username: true, email: true, createdAt: true, onboardingCompleted: true, isAdmin: true,
        _count: { select: { movieRatings: true, watchlistItems: true, reviews: true, spoilerZoneMessages: true, followers: true } },
      },
    }),
  ])
  const lastActive = rows.length
    ? await prisma.$queryRaw<Array<{ userId: string; at: Date }>>`
        SELECT "userId", max(at) AS at FROM (
          SELECT "userId", at FROM ${MEMBER_ACTIONS} actions
          UNION ALL SELECT "userId", "createdAt" FROM "UsageEvent" WHERE "userId" IS NOT NULL
        ) activity WHERE "userId" IN (${Prisma.join(rows.map(row => row.id))}) GROUP BY "userId"`
    : []
  const active = new Map(lastActive.map(row => [row.userId, row.at]))
  return { total, rows: rows.map(row => ({ ...row, lastActiveAt: active.get(row.id) ?? null })) }
}

type Count = { label: string; count: number }

export const behaviorReport = sharedReport(loadBehaviorReport)

async function loadBehaviorReport({ since }: AdminRange) {
  const breakdown = (column: Prisma.Sql, extra = Prisma.empty) => reporting.$queryRaw<Count[]>`
    SELECT ${column} AS label, count(DISTINCT "visitId")::int AS count FROM "UsageEvent"
    WHERE name = 'page_view' AND "createdAt" >= ${since} ${extra} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 12`
  const [routes, referrers, devices, browsers, countries, campaigns, providers, outbound, vitals, errors, visits] = await Promise.all([
    reporting.$queryRaw<Array<{ route: string; views: number; visits: number; seconds: number | null; scroll: number | null }>>`
      SELECT route, (count(*) FILTER (WHERE name = 'page_view'))::int AS views, count(DISTINCT "visitId")::int AS visits,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY value) FILTER (WHERE name = 'page_leave') AS seconds,
        (avg((properties->>'scroll')::float) FILTER (WHERE name = 'page_leave'))::float AS scroll
      FROM "UsageEvent" WHERE name IN ('page_view', 'page_leave') AND "createdAt" >= ${since}
      GROUP BY route ORDER BY views DESC, route LIMIT 40`,
    breakdown(Prisma.sql`referrer`, Prisma.sql`AND referrer IS NOT NULL`),
    breakdown(Prisma.sql`device`),
    breakdown(Prisma.sql`browser`),
    breakdown(Prisma.sql`country`, Prisma.sql`AND country IS NOT NULL`),
    breakdown(Prisma.sql`concat_ws(' / ', properties->>'source', properties->>'campaign')`,
      Prisma.sql`AND (properties ? 'source' OR properties ? 'campaign')`),
    reporting.$queryRaw<Count[]>`SELECT properties->>'provider' AS label, count(*)::int AS count FROM "UsageEvent"
      WHERE name = 'provider_click' AND properties ? 'provider' AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
    reporting.$queryRaw<Count[]>`SELECT properties->>'host' AS label, count(*)::int AS count FROM "UsageEvent"
      WHERE name = 'outbound_click' AND properties ? 'host' AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
    reporting.$queryRaw<Array<{ metric: string; p75: number; samples: number }>>`
      SELECT properties->>'metric' AS metric, percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75, count(*)::int AS samples
      FROM "UsageEvent" WHERE name = 'web_vital' AND value IS NOT NULL AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
    reporting.$queryRaw<Array<{ route: string; error: string; count: number }>>`
      SELECT route, coalesce(properties->>'error', 'Error') AS error, count(*)::int AS count
      FROM "UsageEvent" WHERE name = 'client_error' AND "createdAt" >= ${since} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 15`,
    reporting.$queryRaw<Array<{ visits: number; signedIn: number; pages: number | null; single: number }>>`
      SELECT count(*)::int AS visits, (count(*) FILTER (WHERE member))::int AS "signedIn",
        avg(pages)::float AS pages, (count(*) FILTER (WHERE pages = 1))::int AS single
      FROM (SELECT "visitId", count(*) AS pages, bool_or("userId" IS NOT NULL) AS member FROM "UsageEvent"
        WHERE name = 'page_view' AND "createdAt" >= ${since} GROUP BY "visitId") v`,
  ])
  return { routes, referrers, devices, browsers, countries, campaigns, providers, outbound, vitals, errors, visits: visits[0] }
}

export const searchReport = sharedReport(loadSearchReport)

async function loadSearchReport({ since }: AdminRange) {
  const queries = (having: Prisma.Sql) => reporting.$queryRaw<Array<{ query: string; searches: number; visits: number; results: number }>>`
    SELECT properties->>'query' AS query, count(*)::int AS searches, count(DISTINCT "visitId")::int AS visits, max(value)::int AS results
    FROM "UsageEvent" WHERE name = 'search' AND "createdAt" >= ${since}
    GROUP BY 1 ${having} ORDER BY visits DESC, searches DESC, query LIMIT 50`
  const [top, empty, totals] = await Promise.all([
    queries(Prisma.empty),
    queries(Prisma.sql`HAVING max(value) = 0`),
    reporting.$queryRaw<Array<{ searches: number; empty: number; visits: number; clicked: number }>>`
      WITH searched AS (SELECT "visitId", min("createdAt") AS at, count(*) AS n, count(*) FILTER (WHERE value = 0) AS empty
        FROM "UsageEvent" WHERE name = 'search' AND "createdAt" >= ${since} GROUP BY "visitId")
      SELECT coalesce(sum(n), 0)::int AS searches, coalesce(sum(empty), 0)::int AS empty, count(*)::int AS visits,
        (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "UsageEvent" e WHERE e."visitId" = s."visitId"
          AND e.name = 'title_click' AND e."createdAt" >= s.at)))::int AS clicked FROM searched s`,
  ])
  return { top, empty, totals: totals[0] }
}

export const tasteReport = sharedReport(loadTaste)

async function loadTaste({ since, previousSince }: AdminRange) {
  const [genres, distributions, dna, feedback, personalities, films] = await Promise.all([
    reporting.$queryRaw<Array<{
      genreId: number; ratings: number; members: number; score: number; previous: number | null
      memberMean: number; favorites: number; low: number; saves: number
    }>>`
      WITH members AS (
        SELECT g, "userId", "createdAt" >= ${since} AS recent,
          count(*) AS n, sum(score) AS total, avg(score) AS mean,
          count(*) FILTER (WHERE score >= 80) AS favorites, count(*) FILTER (WHERE score <= 40) AS low
        FROM "MovieRating", unnest("genreIds") g WHERE "createdAt" >= ${previousSince}
        GROUP BY 1, 2, 3
      ), saves AS (
        SELECT g, count(*)::int AS saves FROM "WatchlistItem", unnest("genreIds") g
        WHERE "addedAt" >= ${since} GROUP BY g
      )
      SELECT g AS "genreId", sum(n) FILTER (WHERE recent)::int AS ratings,
        count(*) FILTER (WHERE recent)::int AS members,
        (sum(total) FILTER (WHERE recent) / sum(n) FILTER (WHERE recent))::float AS score,
        avg(mean) FILTER (WHERE recent)::float AS "memberMean",
        CASE WHEN count(*) FILTER (WHERE NOT recent) >= 5
          THEN avg(mean) FILTER (WHERE NOT recent)::float END AS previous,
        sum(favorites) FILTER (WHERE recent)::int AS favorites, sum(low) FILTER (WHERE recent)::int AS low,
        coalesce(max(saves), 0) AS saves
      FROM members LEFT JOIN saves USING (g) GROUP BY g
      HAVING bool_or(recent) ORDER BY ratings DESC, g`,
    reporting.$queryRaw<Array<{ bucket: number | null; decade: string | null; language: string | null; duration: string | null; count: number; dimensions: Array<number | null>; samples: number[]; summary: boolean }>>`
      WITH ratings AS (
        SELECT least(9, greatest(0, (score - 1) / 10))::int AS bucket,
          CASE WHEN "releaseDate" ~ '^[0-9]{4}' THEN left("releaseDate", 3) || '0s' END AS decade,
          "originalLanguage" AS language,
          CASE WHEN runtime <= 0 OR runtime IS NULL THEN NULL WHEN runtime < 90 THEN 'Under 90 min'
            WHEN runtime < 120 THEN '90–119 min' WHEN runtime < 150 THEN '120–149 min' ELSE '150+ min' END AS duration,
          storytelling, characters, entertainment, emotion, complexity, suspense
        FROM "MovieRating" WHERE "createdAt" >= ${since}
      )
      SELECT bucket, decade, language, duration, count(*)::int AS count,
        grouping(bucket, decade, language, duration) = 15 AS summary,
        ARRAY[avg(storytelling)::float, avg(characters)::float, avg(entertainment)::float, avg(emotion)::float, avg(complexity)::float, avg(suspense)::float] AS dimensions,
        ARRAY[count(storytelling)::int, count(characters)::int, count(entertainment)::int, count(emotion)::int, count(complexity)::int, count(suspense)::int] AS samples
      FROM ratings GROUP BY GROUPING SETS ((1), (2), (3), (4), ())`,
    reporting.tasteProfile.aggregate({
      where: { ratingCount: { gt: 0 } }, _count: true,
      _avg: {
        suspenseScore: true, emotionalImpactScore: true, complexityScore: true, humorScore: true,
        realismScore: true, actionScore: true, darknessScore: true,
      },
    }),
    reporting.recommendationFeedback.groupBy({ by: ['feedback'], where: { createdAt: { gte: since } }, _count: true }),
    reporting.userPersonality.groupBy({ by: ['primaryType'], _count: true, orderBy: { _count: { primaryType: 'desc' } }, take: 12 }),
    reporting.$queryRaw<Array<{ tmdbId: number; title: string; ratings: number; score: number; spread: number; category: string }>>`
      WITH films AS (
        SELECT "tmdbId", max(title) AS title, count(*)::int AS ratings, avg(score)::float AS score,
          stddev_pop(score)::float AS spread FROM "MovieRating" WHERE "createdAt" >= ${since}
        GROUP BY 1 HAVING count(*) >= 3
      )
      (SELECT *, 'loved' AS category FROM films ORDER BY score DESC, ratings DESC, 1 LIMIT 20)
      UNION ALL
      (SELECT *, 'divided' AS category FROM films WHERE ratings >= 10 ORDER BY spread DESC, ratings DESC, 1 LIMIT 12)`,
  ])
  const loved = films.filter(row => row.category === 'loved')
  const divided = films.filter(row => row.category === 'divided')
  const scores = distributions.flatMap(({ bucket, count }) => bucket === null ? [] : [{ bucket, count }])
    .sort((a, b) => a.bucket - b.bucket)
  const group = (key: 'decade' | 'language' | 'duration') => distributions.flatMap(row => {
    const label = row[key]
    return label ? [{ label, count: row.count }] : []
  }).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  const decades = group('decade').sort((a, b) => b.label.localeCompare(a.label)).slice(0, 12)
  const languages = group('language').slice(0, 10)
  const durations = group('duration')
  const totals = distributions.find(row => row.summary)
  const aspects = ['Storytelling', 'Characters', 'Entertainment', 'Emotion', 'Complexity', 'Suspense']
    .flatMap((label, index) => {
      const score = totals?.dimensions[index]
      return totals && score != null ? [{ label, score, count: totals.samples[index] }] : []
    })
  return { genres, scores, decades, languages, aspects, durations, dna, feedback, personalities, loved, divided }
}

export async function marketReport(media: 'movie' | 'tv', { days }: AdminRange) {
  const [latest] = await prisma.$queryRaw<Array<{ day: Date | null; first: Date | null }>>`
    SELECT max(day) AS day, min(day) AS first FROM "CatalogSnapshot" WHERE "mediaType" = ${media}`
  if (!latest?.day) return null
  const day = latest.day
  // Compare with the earliest observation inside the window.
  const from = new Date(day.getTime() - days * 86_400_000)
  const [trending, movers, genres, streaming, studios, countries] = await Promise.all([
    prisma.$queryRaw<Array<{ tmdbId: number; title: string; rank: number; releaseDate: string | null; genres: string[]; streamingUs: string[]; popularity: number; voteAverage: number; voteCount: number; revenue: bigint | null; budget: bigint | null; saves: number }>>`
      SELECT s."tmdbId", c.title, s."trendingRank" AS rank, c."releaseDate", c.genres, c."streamingUs", s.popularity,
        s."voteAverage", s."voteCount", c.revenue, c.budget,
        (CASE WHEN s."mediaType" = 'movie' THEN (SELECT count(*) FROM "WatchlistItem" w WHERE w."tmdbId" = s."tmdbId") ELSE 0 END)::int AS saves
      FROM "CatalogSnapshot" s JOIN "CatalogTitle" c USING ("mediaType", "tmdbId")
      WHERE s."mediaType" = ${media} AND s.day = ${day}::date AND s."trendingRank" IS NOT NULL ORDER BY s."trendingRank" LIMIT 50`,
    prisma.$queryRaw<Array<{ tmdbId: number; title: string; popularity: number; before: number; since: Date; newVotes: number }>>`
      SELECT n."tmdbId", c.title, n.popularity, o.popularity AS before, o.day AS since, (n."voteCount" - o."voteCount")::int AS "newVotes"
      FROM "CatalogSnapshot" n
      JOIN LATERAL (SELECT popularity, "voteCount", day FROM "CatalogSnapshot" p WHERE p."mediaType" = n."mediaType" AND p."tmdbId" = n."tmdbId"
        AND p.day >= ${from}::date AND p.day < n.day ORDER BY p.day LIMIT 1) o ON true
      JOIN "CatalogTitle" c ON c."mediaType" = n."mediaType" AND c."tmdbId" = n."tmdbId"
      WHERE n."mediaType" = ${media} AND n.day = ${day}::date AND n.popularity > o.popularity
      ORDER BY n.popularity - o.popularity DESC LIMIT 20`,
    ...([Prisma.sql`c.genres`, Prisma.sql`c."streamingUs"`, Prisma.sql`c.companies`, Prisma.sql`c.countries`].map(column =>
      prisma.$queryRaw<Count[]>`SELECT item AS label, count(*)::int AS count FROM "CatalogSnapshot" s
        JOIN "CatalogTitle" c USING ("mediaType", "tmdbId"), unnest(${column}) item
        WHERE s."mediaType" = ${media} AND s.day = ${day}::date AND (s."trendingRank" IS NOT NULL OR s."popularRank" IS NOT NULL)
        GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 12`)),
  ] as const) as [TrendingTitle[], MarketMover[], Count[], Count[], Count[], Count[]]
  return { day, first: latest.first, trending, movers, genres, streaming, studios, countries }
}
interface TrendingTitle {
  tmdbId: number; title: string; rank: number; releaseDate: string | null; genres: string[]; streamingUs: string[]
  popularity: number; voteAverage: number; voteCount: number; revenue: bigint | null; budget: bigint | null; saves: number
}
interface MarketMover { tmdbId: number; title: string; popularity: number; before: number; since: Date; newVotes: number }

export async function dataInventory() {
  const [runs, events, counts, catalog, optOuts, audit] = await Promise.all([
    prisma.collectionRun.findMany({ orderBy: { startedAt: 'desc' }, take: 14 }),
    prisma.$queryRaw<Array<{ name: string; count: number; last: Date }>>`
      SELECT name, count(*)::int AS count, max("createdAt") AS last FROM "UsageEvent" GROUP BY name ORDER BY count DESC`,
    prisma.$transaction([
      prisma.user.count(), prisma.movieRating.count(), prisma.watchlistItem.count(), prisma.review.count(),
      prisma.spoilerZoneMessage.count(), prisma.collection.count(), prisma.recommendation.count(),
      prisma.recommendationFeedback.count(), prisma.movieNightRoom.count(), prisma.movieNightVote.count(),
      prisma.audienceEvent.count(), prisma.catalogSnapshot.count(),
    ]),
    prisma.$queryRaw<Array<{ mediaType: string; titles: number; detailed: number }>>`
      SELECT "mediaType", count(*)::int AS titles, count("detailsAt")::int AS detailed FROM "CatalogTitle" GROUP BY 1 ORDER BY 1`,
    prisma.usageOptOut.count(),
    prisma.audienceAudit.findMany({
      where: { action: 'platform.exported' }, orderBy: { createdAt: 'desc' }, take: 10,
      select: { id: true, targetId: true, createdAt: true },
    }),
  ])
  const labels = ['Members', 'Ratings', 'Watchlist and history', 'Reviews', 'Spoiler Zone messages', 'Collections',
    'Recommendations', 'Recommendation feedback', 'Movie Night rooms', 'Movie Night votes', 'Research events', 'Daily market snapshots']
  return { runs, events, catalog, optOuts, audit, records: labels.map((label, i) => ({ label, count: counts[i] })) }
}

export const EXPORT_LIMIT = 50_000
export const EXPORTS = {
  titles: 'Film demand',
  searches: 'Searches',
  catalog: 'Entertainment catalog',
  snapshots: 'Daily market snapshots',
} as const
export type ExportName = keyof typeof EXPORTS

/** Exports never include member identifiers. */
export async function exportRows(name: ExportName, range: AdminRange): Promise<object[]> {
  if (name === 'titles') return titleDemand(range, EXPORT_LIMIT)
  if (name === 'searches') return prisma.$queryRaw<object[]>`
    SELECT to_char("createdAt", 'YYYY-MM-DD') AS day, properties->>'query' AS query, count(*)::int AS searches, max(value)::int AS results
    FROM "UsageEvent" WHERE name = 'search' AND "createdAt" >= ${range.since} GROUP BY 1, 2 ORDER BY 1 DESC, 3 DESC LIMIT ${EXPORT_LIMIT}`
  if (name === 'catalog') return prisma.catalogTitle.findMany({ orderBy: { popularity: 'desc' }, take: EXPORT_LIMIT })
  return prisma.catalogSnapshot.findMany({
    where: { day: { gte: range.since } },
    orderBy: [{ day: 'desc' }, { mediaType: 'asc' }, { popularity: 'desc' }], take: EXPORT_LIMIT,
  })
}
