import { prisma } from '@/lib/db'
import { buildTasteModel, type MovieFacts } from '@/lib/recommender/engine'
import { getFriendIds } from './friends'
import { expandEvidence, isAllowed, loadTasteContext, mapLimited, scoreForContext } from './taste-engine'
import { getMovieTasteFacts } from './tmdb'

const FRIEND_RATING_THRESHOLD = 80
/** Loved films followed for this shelf. It shares the page with larger ones. */
const ANCHORS = 10
const DETAIL_LIMIT = 24
/** Each extra friend who loved a film is worth a few points of match. */
const POINTS_PER_EXTRA_FRIEND = 4

export interface FriendRec {
  tmdbId:     number
  title:      string
  posterPath: string | null
  /** 1-99, how likely this member is to enjoy it. */
  matchScore: number
  friendRatings: { username: string; score: number }[]
  explanation: string
}

/** Films friends loved, ordered by how well they suit this member. */
export async function getFriendRecs(userId: string, limit = 12): Promise<FriendRec[]> {
  const [friendIds, context] = await Promise.all([getFriendIds(userId), loadTasteContext(userId)])
  if (friendIds.length === 0 || !context) return []

  const ratings = await prisma.movieRating.findMany({
    where: {
      userId: { in: friendIds },
      score: { gte: FRIEND_RATING_THRESHOLD },
      tmdbId: { notIn: [...context.excludedIds] },
      // No settings row means the default, which is public.
      NOT: { user: { privacy: { ratings: 'private' } } },
    },
    select: {
      tmdbId: true, title: true, posterPath: true, releaseDate: true, genreIds: true, score: true,
      runtime: true, voteAverage: true, voteCount: true, popularity: true, originalLanguage: true,
      keywords: true, user: { select: { username: true } },
    },
    orderBy: { score: 'desc' },
    take: 400,
  })

  const candidates = new Map<number, { movie: MovieFacts; friendRatings: FriendRec['friendRatings'] }>()
  for (const row of ratings) {
    const loved = { username: row.user.username, score: row.score }
    const existing = candidates.get(row.tmdbId)
    if (existing) {
      existing.friendRatings.push(loved)
      continue
    }
    candidates.set(row.tmdbId, {
      friendRatings: [loved],
      movie: {
        id: row.tmdbId, title: row.title, posterPath: row.posterPath, releaseDate: row.releaseDate,
        genreIds: row.genreIds, voteAverage: row.voteAverage ?? 0, voteCount: row.voteCount ?? 0,
        popularity: row.popularity ?? 0, language: row.originalLanguage, runtime: row.runtime, keywords: row.keywords,
      },
    })
  }
  if (candidates.size === 0) return []

  const { evidence } = await expandEvidence(context, ANCHORS)
  const model = buildTasteModel(evidence)
  const rank = <T extends { movie: MovieFacts; friendRatings: FriendRec['friendRatings'] }>(items: T[]) => items
    .map(item => ({ ...item, matchScore: scoreForContext(context, model, item.movie).score.match }))
    .sort((a, b) =>
      (b.matchScore + b.friendRatings.length * POINTS_PER_EXTRA_FRIEND) -
      (a.matchScore + a.friendRatings.length * POINTS_PER_EXTRA_FRIEND) || a.movie.id - b.movie.id)

  const shortlist = rank([...candidates.values()].filter(item => isAllowed(context, item.movie))).slice(0, DETAIL_LIMIT)
  const details = await mapLimited(shortlist, 6, item => getMovieTasteFacts(item.movie.id))
  return rank(shortlist.map((item, index) => {
    const detail = details[index]
    return detail.status === 'fulfilled' ? { ...item, movie: detail.value.facts } : item
  })).slice(0, limit).map(({ movie, friendRatings, matchScore }) => ({
    tmdbId: movie.id,
    title: movie.title,
    posterPath: movie.posterPath,
    matchScore,
    friendRatings: friendRatings.slice(0, 3),
    explanation: explain(friendRatings, matchScore),
  }))
}

function explain(ratings: FriendRec['friendRatings'], matchScore: number): string {
  if (ratings.length === 1) return `${ratings[0].username} rated this ${ratings[0].score} · ${matchScore}% match for you`
  const names = ratings.slice(0, 2).map(rating => rating.username).join(' & ')
  return `Loved by ${names}${ratings.length > 2 ? ` +${ratings.length - 2} more` : ''} · ${matchScore}% match for you`
}
