import { prisma } from '@/lib/db'
import { logActivity } from './activity'
import { awardXP } from './xp'
import { checkAndUpdateAchievements } from './achievements'
import type { WatchlistItemData, WatchStatus } from '@/types'
import { normalizeProgress, progressForStatus, statusForProgress } from '@/lib/plot-passport'

// ─── Add / upsert ─────────────────────────────────────────────────────────────

export async function addToWatchlist(
  userId: string,
  movie: {
    tmdbId: number; title: string; posterPath: string | null
    releaseDate: string | null; genreIds: number[]
    runtime?: number | null; voteAverage?: number | null; matchScore?: number | null
  },
  status: WatchStatus = 'want_to_watch',
): Promise<WatchlistItemData> {
  const item = await prisma.watchlistItem.upsert({
    where:  { userId_tmdbId: { userId, tmdbId: movie.tmdbId } },
    create: {
      userId,
      tmdbId:      movie.tmdbId,
      title:       movie.title,
      posterPath:  movie.posterPath,
      releaseDate: movie.releaseDate,
      genreIds:    Array.isArray(movie.genreIds) ? movie.genreIds : [],
      runtime:     movie.runtime ?? null,
      voteAverage: movie.voteAverage ?? null,
      matchScore:  movie.matchScore ?? null,
      status,
      progressPercent: progressForStatus(status),
      passportUpdatedAt: new Date(),
      watchedAt: status === 'watched' ? new Date() : null,
    },
    update: {
      status,
      progressPercent: progressForStatus(status),
      passportUpdatedAt: new Date(),
      watchedAt: status === 'watched' ? new Date() : null,
    },
  })

  await recordWatchlistAddition(userId, movie.title, status)

  return toData(item)
}

// ─── Update status / rating / notes ──────────────────────────────────────────

export async function updateWatchlistItem(
  userId: string,
  tmdbId: number,
  update: {
    status?: WatchStatus
    rating?: number | null
    notes?: string | null
    rewatchCount?: number
    progressPercent?: number
    currentSeason?: number | null
    currentEpisode?: number | null
  },
): Promise<WatchlistItemData> {
  const existing = await prisma.watchlistItem.findUnique({
    where: { userId_tmdbId: { userId, tmdbId } },
  })
  if (!existing) throw new Error('Watchlist item not found')

  const data: Record<string, unknown> = { ...update, updatedAt: new Date() }
  if (update.progressPercent !== undefined) {
    const progress = normalizeProgress(update.progressPercent)
    data.progressPercent = progress
    data.status = statusForProgress(progress)
  } else if (update.status) {
    data.progressPercent = progressForStatus(update.status, existing.progressPercent)
  }

  if (update.currentSeason !== undefined) {
    data.currentSeason = update.currentSeason === null ? null : Math.max(1, Math.round(update.currentSeason))
  }
  if (update.currentEpisode !== undefined) {
    data.currentEpisode = update.currentEpisode === null ? null : Math.max(1, Math.round(update.currentEpisode))
  }

  const nextStatus = (data.status ?? existing.status) as string
  if (nextStatus === 'watched') {
    data.watchedAt = existing.watchedAt ?? new Date()
  } else if (existing.status === 'watched') {
    data.watchedAt = null
  }
  if (update.status !== undefined || update.progressPercent !== undefined ||
      update.currentSeason !== undefined || update.currentEpisode !== undefined) {
    data.passportUpdatedAt = new Date()
  }

  // Write to DB first — achievement progress calculators query the DB,
  // so the row must already reflect the new status before we check.
  const item = await prisma.watchlistItem.update({
    where: { userId_tmdbId: { userId, tmdbId } },
    data,
  })

  // Now run side-effects that depend on the new DB state
  if (nextStatus === 'watched' && existing.status !== 'watched') {
    await recordMovieWatched(userId, tmdbId, existing.title ?? item.title)
  }

  return toData(item)
}

// ─── Remove ───────────────────────────────────────────────────────────────────

export async function removeFromWatchlist(userId: string, tmdbId: number): Promise<void> {
  await prisma.watchlistItem.deleteMany({ where: { userId, tmdbId } })
}

// ─── Fetch ────────────────────────────────────────────────────────────────────

export async function getWatchlist(
  userId: string,
  opts: { status?: WatchStatus | 'all'; sortBy?: string } = {},
): Promise<WatchlistItemData[]> {
  const where: Record<string, unknown> = { userId }
  if (opts.status && opts.status !== 'all') where.status = opts.status

  let orderBy: Record<string, string> = { addedAt: 'desc' }
  if (opts.sortBy === 'title')      orderBy = { title: 'asc' }
  if (opts.sortBy === 'year')       orderBy = { releaseDate: 'desc' }
  if (opts.sortBy === 'rating')     orderBy = { voteAverage: 'desc' }
  if (opts.sortBy === 'matchScore') orderBy = { matchScore: 'desc' }
  if (opts.sortBy === 'watchedAt')  orderBy = { watchedAt: 'desc' }

  const items = await prisma.watchlistItem.findMany({
    where,
    orderBy,
  })
  return items.map(toData)
}

export async function getWatchlistItem(userId: string, tmdbId: number) {
  return prisma.watchlistItem.findUnique({ where: { userId_tmdbId: { userId, tmdbId } } })
}

// ─── Stats ────────────────────────────────────────────────────────────────────

export async function getWatchlistStats(userId: string) {
  const groups = await prisma.watchlistItem.groupBy({
    by: ['status'], where: { userId }, _count: { _all: true },
  })
  const counts = new Map(groups.map(group => [group.status, group._count._all]))
  return {
    total: groups.reduce((sum, group) => sum + group._count._all, 0),
    watched: counts.get('watched') ?? 0,
    watching: counts.get('watching') ?? 0,
    wantToWatch: counts.get('want_to_watch') ?? 0,
  }
}

// ─── Helper ───────────────────────────────────────────────────────────────────

function toData(item: {
  id: string; tmdbId: number; title: string; posterPath: string | null
  releaseDate: string | null; status: string; rating: number | null
  rewatchCount: number; notes: string | null; watchedAt: Date | null
  progressPercent: number; currentSeason: number | null; currentEpisode: number | null
  passportUpdatedAt: Date | null
  addedAt: Date; matchScore: number | null; voteAverage: number | null
  genreIds: number[]
}): WatchlistItemData {
  return {
    id:          item.id,
    tmdbId:      item.tmdbId,
    title:       item.title,
    posterPath:  item.posterPath,
    releaseDate: item.releaseDate,
    status:      item.status as WatchStatus,
    rating:      item.rating,
    rewatchCount: item.rewatchCount,
    notes:       item.notes,
    watchedAt:   item.watchedAt?.toISOString() ?? null,
    progressPercent: item.progressPercent,
    currentSeason: item.currentSeason,
    currentEpisode: item.currentEpisode,
    passportUpdatedAt: item.passportUpdatedAt?.toISOString() ?? null,
    addedAt:     item.addedAt.toISOString(),
    matchScore:  item.matchScore,
    voteAverage: item.voteAverage,
    genreIds:    item.genreIds,
  }
}

export async function recordWatchlistAddition(userId: string, title: string, status: WatchStatus) {
  await logActivity(userId, 'added_to_watchlist', { movieTitle: title, status })
  await awardXP(userId, 5, 'added_to_watchlist', { movieTitle: title })
  await checkAndUpdateAchievements(userId, 'added_to_watchlist')
}

export async function recordMovieWatched(userId: string, tmdbId: number, title: string) {
  await awardXP(userId, 25, 'watched_movie', { movieTitle: title })
  await checkAndUpdateAchievements(userId, 'watched_movie')
  await logActivity(userId, 'watched_movie', { movieTitle: title, tmdbId })
}
