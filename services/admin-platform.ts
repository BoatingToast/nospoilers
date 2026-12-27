import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { fillDays, type AdminRange } from '@/lib/admin-range'

/** Every deliberate member action, from the records the product already keeps. */
const MEMBER_ACTIONS = Prisma.sql`(
  SELECT "userId", "createdAt" AS at FROM "MovieRating"
  UNION ALL SELECT "userId", "addedAt" FROM "WatchlistItem"
  UNION ALL SELECT "userId", "createdAt" FROM "Review"
  UNION ALL SELECT "userId", "createdAt" FROM "SpoilerZoneMessage" WHERE NOT "isDeleted"
  UNION ALL SELECT "userId", "createdAt" FROM "Collection"
  UNION ALL SELECT "userId", "createdAt" FROM "RecommendationFeedback"
  UNION ALL SELECT "userId", "joinedAt" FROM "MovieNightRoomParticipant" WHERE "userId" IS NOT NULL
  UNION ALL SELECT "followerId", "createdAt" FROM "UserFollow"
)`

const SERIES: Record<string, { label: string; from: Prisma.Sql; count: Prisma.Sql }> = {
  signups: { label: 'New members', from: Prisma.sql`(SELECT id, "createdAt" AS at FROM "User")`, count: Prisma.sql`count(*)` },
  active: { label: 'Active members', from: MEMBER_ACTIONS, count: Prisma.sql`count(DISTINCT "userId")` },
  visits: { label: 'Visits', from: Prisma.sql`(SELECT "visitId", "createdAt" AS at FROM "UsageEvent")`, count: Prisma.sql`count(DISTINCT "visitId")` },
  titleViews: { label: 'Film page views', from: Prisma.sql`(SELECT id, "createdAt" AS at FROM "UsageEvent" WHERE name = 'page_view' AND "tmdbId" IS NOT NULL)`, count: Prisma.sql`count(*)` },
  ratings: { label: 'Ratings', from: Prisma.sql`(SELECT id, "createdAt" AS at FROM "MovieRating")`, count: Prisma.sql`count(*)` },
  watchlist: { label: 'Watchlist saves', from: Prisma.sql`(SELECT id, "addedAt" AS at FROM "WatchlistItem")`, count: Prisma.sql`count(*)` },
  searches: { label: 'Searches', from: Prisma.sql`(SELECT id, "createdAt" AS at FROM "UsageEvent" WHERE name = 'search')`, count: Prisma.sql`count(*)` },
  community: {
    label: 'Reviews and messages',
    from: Prisma.sql`(SELECT id, "createdAt" AS at FROM "Review" UNION ALL SELECT id, "createdAt" FROM "SpoilerZoneMessage" WHERE NOT "isDeleted")`,
    count: Prisma.sql`count(*)`,
  },
}

export async function overviewSeries({ since, previousSince, days }: AdminRange) {
  return Promise.all(Object.entries(SERIES).map(async ([key, { label, from, count }]) => {
    const [daily, totals] = await Promise.all([
      prisma.$queryRaw<Array<{ day: string; value: number }>>`
        SELECT to_char(at, 'YYYY-MM-DD') AS day, ${count}::int AS value
        FROM ${from} s WHERE at >= ${previousSince} GROUP BY 1`,
      // Distinct people cannot be summed from daily counts.
      prisma.$queryRaw<Array<{ current: boolean; value: number }>>`
        SELECT at >= ${since} AS current, ${count}::int AS value
        FROM ${from} s WHERE at >= ${previousSince} GROUP BY 1`,
    ])
    const previous = fillDays(daily, previousSince, days)
    return {
      key, label,
      total: totals.find(row => row.current)?.value ?? 0,
      previousTotal: totals.find(row => !row.current)?.value ?? 0,
      points: fillDays(daily, since, days).map((point, i) => ({ ...point, previous: previous[i].value })),
    }
  }))
}
export type OverviewSeries = Awaited<ReturnType<typeof overviewSeries>>

/** Follows members who joined in the window through their first week. */
export async function activationFunnel({ since }: AdminRange) {
  const [row] = await prisma.$queryRaw<Array<Record<'joined' | 'onboarded' | 'acted' | 'returned', number>>>`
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
export async function titleDemand({ since }: AdminRange, take = 100) {
  return prisma.$queryRaw<TitleDemand[]>`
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

export async function behaviorReport({ since }: AdminRange) {
  const breakdown = (column: Prisma.Sql, extra = Prisma.empty) => prisma.$queryRaw<Count[]>`
    SELECT ${column} AS label, count(DISTINCT "visitId")::int AS count FROM "UsageEvent"
    WHERE name = 'page_view' AND "createdAt" >= ${since} ${extra} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 12`
  const [routes, referrers, devices, browsers, countries, campaigns, providers, outbound, vitals, errors, visits] = await Promise.all([
    prisma.$queryRaw<Array<{ route: string; views: number; visits: number; seconds: number | null; scroll: number | null }>>`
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
    prisma.$queryRaw<Count[]>`SELECT properties->>'provider' AS label, count(*)::int AS count FROM "UsageEvent"
      WHERE name = 'provider_click' AND properties ? 'provider' AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
    prisma.$queryRaw<Count[]>`SELECT properties->>'host' AS label, count(*)::int AS count FROM "UsageEvent"
      WHERE name = 'outbound_click' AND properties ? 'host' AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
    prisma.$queryRaw<Array<{ metric: string; p75: number; samples: number }>>`
      SELECT properties->>'metric' AS metric, percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75, count(*)::int AS samples
      FROM "UsageEvent" WHERE name = 'web_vital' AND value IS NOT NULL AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<Array<{ route: string; error: string; count: number }>>`
      SELECT route, coalesce(properties->>'error', 'Error') AS error, count(*)::int AS count
      FROM "UsageEvent" WHERE name = 'client_error' AND "createdAt" >= ${since} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 15`,
    prisma.$queryRaw<Array<{ visits: number; signedIn: number; pages: number | null; single: number }>>`
      SELECT count(*)::int AS visits, (count(*) FILTER (WHERE member))::int AS "signedIn",
        avg(pages)::float AS pages, (count(*) FILTER (WHERE pages = 1))::int AS single
      FROM (SELECT "visitId", count(*) AS pages, bool_or("userId" IS NOT NULL) AS member FROM "UsageEvent"
        WHERE name = 'page_view' AND "createdAt" >= ${since} GROUP BY "visitId") v`,
  ])
  return { routes, referrers, devices, browsers, countries, campaigns, providers, outbound, vitals, errors, visits: visits[0] }
}

export async function searchReport({ since }: AdminRange) {
  const queries = (having: Prisma.Sql) => prisma.$queryRaw<Array<{ query: string; searches: number; visits: number; results: number }>>`
    SELECT properties->>'query' AS query, count(*)::int AS searches, count(DISTINCT "visitId")::int AS visits, max(value)::int AS results
    FROM "UsageEvent" WHERE name = 'search' AND "createdAt" >= ${since}
    GROUP BY 1 ${having} ORDER BY visits DESC, searches DESC, query LIMIT 50`
  const [top, empty, totals] = await Promise.all([
    queries(Prisma.empty),
    queries(Prisma.sql`HAVING max(value) = 0`),
    prisma.$queryRaw<Array<{ searches: number; empty: number; visits: number; clicked: number }>>`
      WITH searched AS (SELECT "visitId", min("createdAt") AS at, count(*) AS n, count(*) FILTER (WHERE value = 0) AS empty
        FROM "UsageEvent" WHERE name = 'search' AND "createdAt" >= ${since} GROUP BY "visitId")
      SELECT coalesce(sum(n), 0)::int AS searches, coalesce(sum(empty), 0)::int AS empty, count(*)::int AS visits,
        (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "UsageEvent" e WHERE e."visitId" = s."visitId"
          AND e.name = 'title_click' AND e."createdAt" >= s.at)))::int AS clicked FROM searched s`,
  ])
  return { top, empty, totals: totals[0] }
}

export async function tasteReport({ since }: AdminRange) {
  const [genres, scores, decades, languages, dna, feedback, personalities, loved] = await Promise.all([
    prisma.$queryRaw<Array<{ genreId: number; ratings: number; members: number; score: number }>>`
      SELECT g AS "genreId", count(*)::int AS ratings, count(DISTINCT "userId")::int AS members, avg(score)::float AS score
      FROM "MovieRating", unnest("genreIds") g WHERE "createdAt" >= ${since} GROUP BY g ORDER BY ratings DESC`,
    prisma.$queryRaw<Array<{ bucket: number; count: number }>>`
      SELECT least(9, greatest(0, (score - 1) / 10))::int AS bucket, count(*)::int AS count
      FROM "MovieRating" WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<Count[]>`SELECT left("releaseDate", 3) || '0s' AS label, count(*)::int AS count FROM "MovieRating"
      WHERE "releaseDate" ~ '^[0-9]{4}' AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 1 DESC LIMIT 12`,
    prisma.$queryRaw<Count[]>`SELECT "originalLanguage" AS label, count(*)::int AS count FROM "MovieRating"
      WHERE "originalLanguage" IS NOT NULL AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    prisma.tasteProfile.aggregate({
      where: { ratingCount: { gt: 0 } }, _count: true,
      _avg: {
        suspenseScore: true, emotionalImpactScore: true, complexityScore: true, humorScore: true,
        realismScore: true, actionScore: true, darknessScore: true,
      },
    }),
    prisma.recommendationFeedback.groupBy({ by: ['feedback'], where: { createdAt: { gte: since } }, _count: true }),
    prisma.userPersonality.groupBy({ by: ['primaryType'], _count: true, orderBy: { _count: { primaryType: 'desc' } }, take: 12 }),
    prisma.$queryRaw<Array<{ tmdbId: number; title: string; ratings: number; score: number }>>`
      SELECT "tmdbId", max(title) AS title, count(*)::int AS ratings, avg(score)::float AS score FROM "MovieRating"
      WHERE "createdAt" >= ${since} GROUP BY 1 HAVING count(*) >= 3 ORDER BY score DESC, ratings DESC LIMIT 20`,
  ])
  return { genres, scores, decades, languages, dna, feedback, personalities, loved }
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
