import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { enforceRateLimit } from '@/lib/rate-limit'
import { filmSignals, recordSignals } from '@/services/lumi-research'
import { getMovieTasteFacts } from '@/services/tmdb'

export async function POST(request: Request) {
  const at = new Date()
  const userId = (await getServerSession(authOptions))?.user.id
  if (!userId) return new Response(null, { status: 401 })
  const limited = await enforceRateLimit(request, { scope: 'lumi-feedback', identifier: userId, limit: 40, windowMs: 600000 })
  if (limited) return limited
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return new Response(null, { status: 415 })
  }
  const body = await request.json().catch(() => null)
  const tmdbId = body?.id
  if (!Number.isInteger(tmdbId) || tmdbId < 1 || tmdbId > 2147483647 || typeof body?.like !== 'boolean') {
    return new Response(null, { status: 400 })
  }
  const result = await getMovieTasteFacts(tmdbId).catch(() => null)
  if (!result || result.facts.id !== tmdbId) return new Response(null, { status: 503 })
  const { title, posterPath, releaseDate, genreIds } = result.facts
  const feedback = body.like ? 'liked' : 'not_interested'
  await prisma.$transaction(async db => {
    const pick = await db.recommendation.upsert({
      where: { userId_tmdbId: { userId, tmdbId } },
      create: { userId, tmdbId, title, posterPath, releaseDate, genreIds, matchScore: 0, explanation: 'Lumi pick' },
      update: { genreIds }, select: { id: true },
    })
    await db.recommendationFeedback.upsert({
      where: { recommendationId: pick.id }, create: { userId, recommendationId: pick.id, feedback }, update: { feedback },
    })
  })
  await recordSignals(userId, filmSignals(genreIds, body.like), at).catch(() => console.warn('[lumi] research unavailable'))
  return Response.json({ feedback })
}
