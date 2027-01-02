import { prisma } from '@/lib/db'
import { diversify } from '@/lib/recommender/engine'
import { explainScore, loadTasteContext, rankForContext } from './taste-engine'

const SAVED_RECOMMENDATIONS = 30

/**
 * Generates and stores up to 30 recommendations for a user.
 * Refreshes current recommendations while preserving rows that carry feedback.
 */
const activeGenerations = new Map<string, Promise<number>>()

export function generateRecommendations(userId: string): Promise<number> {
  const active = activeGenerations.get(userId)
  if (active) return active
  const generation = buildRecommendations(userId).finally(() => {
    if (activeGenerations.get(userId) === generation) activeGenerations.delete(userId)
  })
  activeGenerations.set(userId, generation)
  return generation
}

async function buildRecommendations(userId: string): Promise<number> {
  const context = await loadTasteContext(userId)
  if (!context || context.evidence.length === 0) return 0

  const { ranked, model } = await rankForContext(context)
  const scored = diversify(ranked, SAVED_RECOMMENDATIONS)
    .map(item => ({ movie: item.movie, score: item.score.match, explanation: explainScore(item, model) }))
  if (scored.length === 0) return 0

  // Upsert the fresh set and only remove stale rows that have no feedback.
  // RecommendationFeedback belongs to a Recommendation row, so deleting every
  // row here used to erase the very signals the ranking engine should learn from.
  const freshTmdbIds = scored.map(({ movie }) => movie.id)
  await prisma.$transaction([
    ...scored.map(({ movie, score, explanation }) => prisma.recommendation.upsert({
      where: { userId_tmdbId: { userId, tmdbId: movie.id } },
      create: {
        userId,
        tmdbId:      movie.id,
        title:       movie.title,
        genreIds:    movie.genreIds,
        posterPath:  movie.posterPath,
        releaseDate: movie.releaseDate,
        matchScore:  score,
        explanation,
      },
      update: {
        title:       movie.title,
        genreIds:    movie.genreIds,
        posterPath:  movie.posterPath,
        releaseDate: movie.releaseDate,
        matchScore:  score,
        explanation,
      },
    })),
    prisma.recommendation.deleteMany({
      where: {
        userId,
        tmdbId: { notIn: freshTmdbIds },
        feedback: { is: null },
      },
    }),
  ])
  return scored.length
}

/**
 * Returns paginated recommendations from the database.
 * Auto-generates if none exist yet.
 */
export async function getRecommendations(
  userId: string,
  page = 1,
  limit = 10
): Promise<{ items: import('@/types').RecommendationItem[]; hasMore: boolean; total: number }> {
  // Keep feedback rows as evidence, but never surface a passed film again.
  const where = {
    userId, matchScore: { gt: 0 },
    NOT: { feedback: { is: { feedback: { in: ['dismissed', 'not_interested', 'watched'] } } } },
  }
  const readPage = () => prisma.recommendation.findMany({
    where,
    orderBy: [{ matchScore: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * limit,
    take: limit,
    select: {
      id: true, tmdbId: true, title: true, posterPath: true,
      releaseDate: true, matchScore: true, explanation: true,
      feedback: { select: { feedback: true } },
    },
  })
  let [items, total] = await Promise.all([readPage(), prisma.recommendation.count({ where })])
  if (total === 0 && await generateRecommendations(userId) > 0) {
    [items, total] = await Promise.all([readPage(), prisma.recommendation.count({ where })])
  }
  return {
    items: items.map(({ feedback, ...item }) => ({ ...item, feedback: feedback?.feedback ?? null })),
    hasMore: page * limit < total,
    total,
  }
}
