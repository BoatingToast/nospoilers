import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { USAGE_RETENTION_DAYS } from '@/lib/usage-events'
import {
  getCatalogDetail, getCatalogList,
  type CatalogDetail, type CatalogListItem, type CatalogMedia,
} from '@/services/tmdb'

/** TMDb's terms cap how long its data may be stored, so history is trimmed. */
export const CATALOG_RETENTION_DAYS = 180
const DETAIL_REFRESH_DAYS = 7
const BATCH = 6

const FEEDS: Array<{ media: CatalogMedia; list: string; path: string; pages: number }> = [
  { media: 'movie', list: 'trending', path: '/trending/movie/day', pages: 5 },
  { media: 'movie', list: 'popular', path: '/movie/popular', pages: 5 },
  { media: 'movie', list: 'in_theaters', path: '/movie/now_playing', pages: 3 },
  { media: 'movie', list: 'upcoming', path: '/movie/upcoming', pages: 3 },
  { media: 'movie', list: 'top_rated', path: '/movie/top_rated', pages: 5 },
  { media: 'tv', list: 'trending', path: '/trending/tv/day', pages: 5 },
  { media: 'tv', list: 'popular', path: '/tv/popular', pages: 5 },
  { media: 'tv', list: 'on_the_air', path: '/tv/on_the_air', pages: 3 },
  { media: 'tv', list: 'top_rated', path: '/tv/top_rated', pages: 5 },
]

interface Observation {
  media: CatalogMedia
  item: CatalogListItem
  lists: Set<string>
  trendingRank: number | null
  popularRank: number | null
}

const names = (items: Array<{ name: string }> | undefined, limit: number) =>
  [...new Set((items ?? []).map(item => item.name).filter(Boolean))].slice(0, limit)
const positive = (value: number | null | undefined) => (value && value > 0 ? Math.round(value) : null)
const money = (value: number | null | undefined) => {
  const amount = positive(value)
  return amount === null ? null : BigInt(amount)
}

function listFacts(item: CatalogListItem) {
  return {
    title: (item.title ?? item.name ?? 'Untitled').slice(0, 300),
    posterPath: item.poster_path ?? null,
    releaseDate: (item.release_date ?? item.first_air_date)?.slice(0, 10) || null,
    originalLanguage: item.original_language?.slice(0, 8) ?? null,
    popularity: item.popularity ?? 0,
    voteAverage: item.vote_average ?? 0,
    voteCount: item.vote_count ?? 0,
  }
}

export function detailFacts(media: CatalogMedia, detail: CatalogDetail) {
  const crew = detail.credits?.crew ?? []
  return {
    ...listFacts(detail),
    genres: names(detail.genres, 10),
    countries: (detail.production_countries?.map(country => country.iso_3166_1)
      ?? detail.origin_country ?? []).slice(0, 10),
    companies: names([...(detail.networks ?? []), ...(detail.production_companies ?? [])], 8),
    keywords: names(detail.keywords?.keywords ?? detail.keywords?.results, 25),
    creators: media === 'tv' ? names(detail.created_by, 5) : names(crew.filter(p => p.job === 'Director'), 5),
    topCast: names(detail.credits?.cast, 8),
    streamingUs: [...new Set((detail['watch/providers']?.results?.US?.flatrate ?? [])
      .map(provider => provider.provider_name))].slice(0, 12),
    runtime: positive(detail.runtime),
    seasons: positive(detail.number_of_seasons),
    episodes: positive(detail.number_of_episodes),
    budget: money(detail.budget),
    revenue: money(detail.revenue),
    status: detail.status?.slice(0, 40) ?? null,
    detailsAt: new Date(),
  }
}

async function inBatches<T>(items: T[], deadline: number, work: (item: T) => Promise<void>) {
  let failed = 0
  let completed = 0
  for (let index = 0; index < items.length && Date.now() < deadline; index += BATCH) {
    const results = await Promise.allSettled(items.slice(index, index + BATCH).map(work))
    for (const result of results) if (result.status === 'fulfilled') completed++; else failed++
  }
  return { completed, failed }
}

/**
 * One daily pass: observe every feed, store a snapshot per title, then fill in
 * full details for the stalest titles until the time budget is spent.
 */
export async function collectEntertainmentData(budgetMs = 42_000) {
  const startedAt = Date.now()
  const day = new Date(new Date(startedAt).toISOString().slice(0, 10))
  const run = await prisma.collectionRun.create({ data: {} })
  let titles = 0
  let details = 0
  let errors = 0
  try {
    const observed = new Map<string, Observation>()
    const pages = FEEDS.flatMap(feed => Array.from({ length: feed.pages }, (_, i) => ({ feed, page: i + 1 })))
    const lists = await inBatches(pages, startedAt + budgetMs * 0.4, async ({ feed, page }) => {
      const items = await getCatalogList(feed.path, page)
      items.forEach((item, index) => {
        if (item.adult || !Number.isSafeInteger(item.id)) return
        const key = `${feed.media}:${item.id}`
        const entry = observed.get(key)
          ?? { media: feed.media, item, lists: new Set<string>(), trendingRank: null, popularRank: null }
        const rank = (page - 1) * 20 + index + 1
        entry.lists.add(feed.list)
        if (feed.list === 'trending') entry.trendingRank = Math.min(entry.trendingRank ?? rank, rank)
        if (feed.list === 'popular') entry.popularRank = Math.min(entry.popularRank ?? rank, rank)
        observed.set(key, entry)
      })
    })
    errors += lists.failed

    // Films members rate or save are tracked too, even when no chart lists them.
    const memberTitles = await prisma.$queryRaw<Array<{ tmdbId: number; title: string }>>`
      SELECT "tmdbId", max(title) AS title FROM (
        SELECT "tmdbId", title FROM "MovieRating" UNION ALL SELECT "tmdbId", title FROM "WatchlistItem"
      ) saved
      WHERE "tmdbId" > 0
        AND NOT EXISTS (SELECT 1 FROM "CatalogTitle" c WHERE c."mediaType" = 'movie' AND c."tmdbId" = saved."tmdbId")
      GROUP BY "tmdbId" ORDER BY count(*) DESC LIMIT 200`

    const seenAt = new Date()
    const observations = [...observed.values()]
    await prisma.catalogTitle.createMany({
      data: [
        ...observations.map(({ media, item }) => ({ mediaType: media, tmdbId: item.id, ...listFacts(item) })),
        ...memberTitles.map(row => ({ mediaType: 'movie', tmdbId: row.tmdbId, title: row.title })),
      ],
      skipDuplicates: true,
    })
    const updates: Prisma.PrismaPromise<unknown>[] = observations.map(({ media, item }) =>
      prisma.catalogTitle.update({
        where: { mediaType_tmdbId: { mediaType: media, tmdbId: item.id } },
        data: { ...listFacts(item), lastSeenAt: seenAt },
        select: { tmdbId: true },
      }))
    for (let index = 0; index < updates.length; index += 100) await prisma.$transaction(updates.slice(index, index + 100))
    // A rerun on the same day replaces that day's observation.
    await prisma.$transaction([
      prisma.catalogSnapshot.deleteMany({
        where: { day, OR: (['movie', 'tv'] as const).map(media => ({
          mediaType: media,
          tmdbId: { in: observations.filter(entry => entry.media === media).map(entry => entry.item.id) },
        })) },
      }),
      prisma.catalogSnapshot.createMany({
        data: observations.map(entry => ({
          mediaType: entry.media, tmdbId: entry.item.id, day,
          popularity: entry.item.popularity ?? 0,
          voteAverage: entry.item.vote_average ?? 0,
          voteCount: entry.item.vote_count ?? 0,
          trendingRank: entry.trendingRank, popularRank: entry.popularRank, lists: [...entry.lists],
        })),
      }),
    ])
    titles = observations.length

    const stale = await prisma.catalogTitle.findMany({
      where: { OR: [
        { detailsAt: null },
        { detailsAt: { lt: new Date(startedAt - DETAIL_REFRESH_DAYS * 86_400_000) } },
      ] },
      orderBy: [{ detailsAt: { sort: 'asc', nulls: 'first' } }, { popularity: 'desc' }],
      take: 500,
      select: { mediaType: true, tmdbId: true },
    })
    const refreshed = await inBatches(stale, startedAt + budgetMs, async ({ mediaType, tmdbId }) => {
      const media = mediaType as CatalogMedia
      const detail = await getCatalogDetail(media, tmdbId)
      await prisma.catalogTitle.update({
        where: { mediaType_tmdbId: { mediaType, tmdbId } },
        data: detailFacts(media, detail),
        select: { tmdbId: true },
      })
    })
    details = refreshed.completed
    errors += refreshed.failed

    await trimHistory(startedAt)
    const status = titles === 0 ? 'failed' : errors ? 'partial' : 'completed'
    await prisma.collectionRun.update({
      where: { id: run.id },
      data: {
        status, titles, details, errors, finishedAt: new Date(),
        message: titles === 0 ? 'No catalog list could be read. Check the TMDb credentials.' : null,
      },
    })
    return { status, titles, details, errors }
  } catch (error) {
    await prisma.collectionRun.update({
      where: { id: run.id },
      data: {
        status: 'failed', titles, details, errors: errors + 1, finishedAt: new Date(),
        message: error instanceof Error ? error.name : 'Unknown error',
      },
    }).catch(() => undefined)
    throw error
  }
}

async function trimHistory(now: number) {
  const catalogCutoff = new Date(now - CATALOG_RETENTION_DAYS * 86_400_000)
  await prisma.usageEvent.deleteMany({
    where: { createdAt: { lt: new Date(now - USAGE_RETENTION_DAYS * 86_400_000) } },
  })
  await prisma.catalogSnapshot.deleteMany({ where: { day: { lt: catalogCutoff } } })
  // Titles whose stored facts were never refreshed inside the window.
  await prisma.catalogTitle.deleteMany({
    where: {
      lastSeenAt: { lt: catalogCutoff },
      OR: [{ detailsAt: null }, { detailsAt: { lt: catalogCutoff } }],
    },
  })
}
