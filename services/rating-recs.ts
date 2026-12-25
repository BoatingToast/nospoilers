import { loadTasteContext, rankForContext } from './taste-engine'
import type { RatingRec } from '@/types'

const MAX_RESULTS = 12

/** "Based on your ratings": ranked films that a highly rated film led to. */
export async function getRatingBasedRecs(userId: string): Promise<RatingRec[]> {
  const context = await loadTasteContext(userId)
  if (!context?.evidence.some(item => item.rating !== undefined && item.weight > 0.2)) return []

  const { ranked } = await rankForContext(context)
  const results: RatingRec[] = []
  for (const { movie, score } of ranked) {
    const because = score.because
      .flatMap(link => link.rating === undefined ? [] : [{ tmdbId: link.id, title: link.title, score: link.rating }])
      .slice(0, 3)
    if (because.length === 0) continue

    results.push({
      tmdbId: movie.id,
      title: movie.title,
      posterPath: movie.posterPath,
      releaseDate: movie.releaseDate,
      matchScore: score.match,
      because,
      explanation: because.length === 1
        ? `Because you rated ${because[0].title} ${because[0].score}`
        : `Links ${because[0].title} (${because[0].score}) and ${because[1].title} (${because[1].score})`,
    })
    if (results.length >= MAX_RESULTS) break
  }
  return results
}
