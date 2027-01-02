import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { progressForStatus, statusForProgress } from '@/lib/plot-passport'
import { enforceRateLimit } from '@/lib/rate-limit'
import { trustedIntent } from '@/lib/lumi-agent'
import type { StoredPlan } from '@/services/lumi-agent'
import { getMovieTasteFacts } from '@/services/tmdb'
import { recordMovieWatched, recordWatchlistAddition } from '@/services/watchlist'
import { recalcTasteProfile } from '@/services/ratings'
import { logActivity } from '@/services/activity'

class Changed extends Error {}

export async function POST(request: Request) {
  const userId = (await getServerSession(authOptions))?.user.id
  if (!userId) return new Response(null, { status: 401 })
  const limited = await enforceRateLimit(request, { scope: 'lumi-confirm', identifier: userId, limit: 20, windowMs: 60000 })
  if (limited) return limited
  const body = await request.json().catch(() => null)
  if (typeof body?.id !== 'string' || !['confirm', 'cancel'].includes(body.action)) return new Response(null, { status: 400 })
  const where = { userId, id: body.id }
  if (body.action === 'cancel') {
    await prisma.lumiProposal.deleteMany({ where })
    return Response.json({ content: 'Canceled. No changes made.' })
  }
  const stale = () => Response.json({ content: 'This preview expired or the data changed. Ask for a fresh preview.' }, { status: 409 })
  const pending = await prisma.lumiProposal.findFirst({ where: { ...where, expiresAt: { gt: new Date() } } })
  if (!pending) return stale()
  const { intent, ids, versions, collectionId, noticeIds, movies: snapshots } = pending.plan as unknown as StoredPlan
  if (!trustedIntent(intent)) return stale()
  const { operation, collection, value } = intent
  const afterCommit: Array<() => Promise<unknown>> = []
  try {
    // Fetch metadata outside the transaction. Only the server-issued proposal
    // selects the records. Never accept a modified score, owner or title here.
    const catalogRequired = ['queue', 'watching', 'watched', 'progress', 'rate'].includes(operation)
    const films = await Promise.all(ids.map(async (tmdbId, index) => {
      if (!catalogRequired) {
        const original = snapshots[index]
        if (original?.tmdbId !== tmdbId) throw new Changed()
        return { ...original, genreIds: [], runtime: null, voteAverage: null }
      }
      const { facts } = await getMovieTasteFacts(tmdbId)
      if (facts.id !== tmdbId) throw new Changed()
      return { tmdbId, title: facts.title, releaseDate: facts.releaseDate, posterPath: facts.posterPath,
        genreIds: facts.genreIds, runtime: facts.runtime, voteAverage: facts.voteAverage }
    }))
    const receipt = await prisma.$transaction(async db => {
      const claim = await db.lumiProposal.deleteMany({ where: { ...where, expiresAt: { gt: new Date() } } })
      if (!claim.count) throw new Changed()
      if (operation === 'read') {
        const result = await db.notification.updateMany({
          where: { recipientId: userId, id: { in: noticeIds }, read: false }, data: { read: true },
        })
        return { content: 'Marked ' + result.count + ' notifications as read.', href: '/notifications' }
      }
      if (operation === 'create' || operation === 'append') {
        const movies = films.map(({ tmdbId, title, releaseDate, posterPath }) => ({ tmdbId, title, releaseDate, posterPath }))
        if (operation === 'create') {
          const existing = await db.collection.findFirst({ where: { userId, title: { equals: collection, mode: 'insensitive' } } })
          if (existing) throw new Changed()
          const created = await db.collection.create({
            data: { userId, title: collection, isPublic: false, coverPath: movies[0].posterPath,
              movies: { create: movies.map((movie, position) => ({ ...movie, position })) } },
          })
          return { content: 'Created “' + created.title + '” privately with ' + movies.length + (movies.length === 1 ? ' film.' : ' films.'), href: '/collections/' + created.id }
        }
        const list = await db.collection.findFirst({
          where: { id: collectionId, userId, updatedAt: new Date(versions[0]) },
          select: { id: true, title: true, movies: { orderBy: { position: 'desc' }, take: 1, select: { position: true } } },
        })
        if (!list) throw new Changed()
        const start = (list.movies[0]?.position ?? -1) + 1
        const result = await db.collectionMovie.createMany({
          data: movies.map((movie, i) => ({ ...movie, collectionId, position: start + i })), skipDuplicates: true,
        })
        await db.collection.update({ where: { id: collectionId, userId }, data: { updatedAt: new Date() } })
        return { content: 'Added ' + result.count + ' new films to “' + list.title + '”.', href: '/collections/' + list.id }
      }
      if (operation === 'rate') {
        const film = films[0]
        if (versions[0]) {
          const changed = await db.movieRating.updateMany({
            where: { userId, tmdbId: film.tmdbId, updatedAt: new Date(versions[0]) }, data: { score: value },
          })
          if (!changed.count) throw new Changed()
        } else {
          await db.movieRating.create({ data: { userId, ...film, score: value } })
        }
        afterCommit.push(() => recalcTasteProfile(userId), () => logActivity(userId, 'rated_movie', {
          tmdbId: film.tmdbId, movieTitle: film.title, score: value,
        }))
        return { content: 'Rated ' + film.title + ' ' + value + '/100.', href: '/ratings' }
      }
      if (['liked', 'dismissed', 'not_interested'].includes(operation)) {
        for (const tmdbId of ids) {
          const rec = await db.recommendation.findUnique({ where: { userId_tmdbId: { userId, tmdbId } } })
          if (!rec || !versions.includes(rec.id)) throw new Changed()
          await db.recommendationFeedback.upsert({
            where: { recommendationId: rec.id }, create: { recommendationId: rec.id, userId, feedback: operation },
            update: { feedback: operation },
          })
        }
        return { content: 'Updated feedback on ' + films.length + ' recommendations.', href: '/my-recommendations' }
      }
      if (!['queue', 'watching', 'watched', 'progress', 'remove'].includes(operation)) throw new Changed()
      for (const [index, film] of films.entries()) {
        const { tmdbId, title } = film
        const previous = await db.watchlistItem.findUnique({ where: { userId_tmdbId: { userId, tmdbId } } })
        if ((previous?.updatedAt.toISOString() ?? '') !== versions[index]) throw new Changed()
        if (operation === 'remove') {
          await db.watchlistItem.delete({ where: { userId_tmdbId: { userId, tmdbId } } })
          continue
        }
        const progressPercent = operation === 'progress' ? value : progressForStatus(
          operation === 'queue' ? 'want_to_watch' : operation, previous?.progressPercent,
        )
        const status = statusForProgress(progressPercent)
        const change = {
          progressPercent, status, passportUpdatedAt: new Date(),
          watchedAt: status === 'watched' ? previous?.watchedAt ?? new Date() : null,
        }
        if (!previous) {
          await db.watchlistItem.create({ data: { userId, ...film, ...change } })
          afterCommit.push(() => recordWatchlistAddition(userId, title, status))
        } else {
          await db.watchlistItem.update({ where: { userId_tmdbId: { userId, tmdbId } }, data: change })
          if (status === 'watched' && previous.status !== status) afterCommit.push(() => recordMovieWatched(userId, tmdbId, title))
        }
      }
      return { content: 'Updated your watchlist for ' + films.map(movie => movie.title).join(', ') + '.', href: '/watchlist' }
    }, { isolationLevel: 'Serializable' })
    const effects = await Promise.allSettled(afterCommit.map(run => run()))
    if (effects.some(effect => effect.status === 'rejected')) receipt.content += ' Some profile updates are delayed.'
    return Response.json(receipt)
  } catch (error) {
    if (error instanceof Changed || (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code)))) return stale()
    return Response.json({ content: 'I couldn’t verify the change. Check the destination before trying again.' }, { status: 503 })
  }
}
