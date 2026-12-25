import { factsFromListing, loadTasteContext, rankForContext } from './taste-engine'
import { getHiddenGems } from './tmdb'
import type { TMDbMovie } from '@/types'

const MAX_VOTES = 2_500
const MIN_RATING = 6.8

/** Well-regarded films few people have seen, ordered by this member's taste. */
export async function getHiddenGemsForUser(userId: string, limit = 8): Promise<TMDbMovie[]> {
  const context = await loadTasteContext(userId)
  if (!context) return []

  const listed = await getHiddenGems().then(response => response.results).catch(() => [])
  const { ranked } = await rankForContext(context, { extra: listed.map(factsFromListing) })
  return ranked
    .filter(({ movie }) => movie.voteCount <= MAX_VOTES && movie.voteAverage >= MIN_RATING)
    .slice(0, limit)
    .map(({ movie }) => ({
      id: movie.id,
      title: movie.title,
      overview: '',
      poster_path: movie.posterPath,
      backdrop_path: null,
      release_date: movie.releaseDate ?? '',
      vote_average: movie.voteAverage,
      vote_count: movie.voteCount,
      genre_ids: movie.genreIds,
      popularity: movie.popularity,
      original_language: movie.language ?? '',
      runtime: movie.runtime,
    }))
}
