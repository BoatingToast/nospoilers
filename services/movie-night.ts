import { prisma } from '@/lib/db'
import { buildTasteModel, type MovieFacts, type TasteModel } from '@/lib/recommender/engine'
import {
  buildBallot,
  describeGroupPick,
  groupFit,
  rankForGroup,
  type GroupFilters,
  type MovieNightMood,
} from '@/lib/movie-night-ranking'
import { GENRE_NAMES } from './dna'
import {
  expandEvidence,
  factsFromListing,
  isAllowed,
  loadTasteContext,
  mapLimited,
  scoreForContext,
  vibeOf,
  type TasteContext,
} from './taste-engine'
import { getMovieTasteFacts, getTopRatedMovies } from './tmdb'
import type { DNAScores, MovieNightCandidate, MovieNightParticipant, MovieNightSeed } from '@/types'

const MAX_FRIENDS = 8
/** Loved films followed per person. A group shares the request budget. */
const ANCHORS_PER_PERSON = 10
const MAX_CANDIDATES = 90
const MIN_VOTES = 150
const CONCURRENCY = 8
export const BALLOT_SIZE = 10

interface GroupMember {
  context: TasteContext
  evidence: TasteContext['evidence']
}

const ramp = (value: number, from: number, to: number) => Math.max(0, Math.min(1, (value - from) / (to - from)))

/** How well a film's tone suits each mood, 0 to 1. */
export function moodFit(movie: MovieFacts, vibe: DNAScores): Record<MovieNightMood, number> {
  const has = (...ids: number[]) => ids.some(id => movie.genreIds.includes(id)) ? 1 : 0
  const fame = ramp(Math.log10(movie.voteCount + 1), 2.8, 4.2)
  return {
    crowd: (fame + ramp(vibe.humorScore + vibe.actionScore, 9, 14) + ramp(8 - vibe.darknessScore, 0, 3)) / 3,
    tense: (ramp(vibe.suspenseScore, 5, 8) * 2 + has(53, 27, 9648)) / 3,
    chill: (ramp(9 - vibe.darknessScore, 1, 4.5) + ramp(9 - vibe.suspenseScore, 1, 4.5) + has(35, 10749, 10751, 16, 10402)) / 3,
    deep: (ramp(vibe.complexityScore, 5, 8) + ramp(vibe.emotionalImpactScore, 5, 8) + (1 - has(28, 35))) / 3,
    wildcard: 1 - fame,
  }
}

interface Sharing {
  ratings: boolean
  watchlist: boolean
}

/** What each person lets the planner show. The planner only lists friends. */
async function loadSharing(viewerId: string, userIds: string[]): Promise<Map<string, Sharing>> {
  const rows = await prisma.userPrivacy.findMany({
    where: { userId: { in: userIds } },
    select: { userId: true, ratings: true, watchlist: true },
  })
  return new Map(userIds.map(id => {
    const row = rows.find(item => item.userId === id)
    return [id, {
      ratings: id === viewerId || row?.ratings !== 'private',
      watchlist: id === viewerId || row?.watchlist !== 'private',
    }]
  }))
}

/**
 * Score one shared pool of films for every person in the group. This is the
 * whole difference from a merged watchlist: a film only one person has saved
 * still gets a real prediction for everybody else.
 */
async function scoreGroup(contexts: TasteContext[], sharing: Map<string, Sharing>): Promise<MovieNightCandidate[]> {
  const pool = new Map<number, MovieFacts>()
  const members: GroupMember[] = []
  const expansions = await mapLimited(contexts, 2, context => expandEvidence(context, ANCHORS_PER_PERSON))
  for (const [index, context] of contexts.entries()) {
    const expansion = expansions[index]
    if (expansion.status === 'rejected') throw expansion.reason
    const expanded = expansion.value
    for (const [id, movie] of expanded.pool) if (!pool.has(id)) pool.set(id, movie)
    members.push({ context, evidence: expanded.evidence })
  }
  // Saved films and shared favourites belong in the pool even when no
  // connection leads to them. Favourites only surface if rewatches are allowed.
  for (const { context, evidence } of members) {
    for (const { movie, weight, kind } of evidence) {
      if ((kind === 'watchlist' || weight >= 0.8) && !pool.has(movie.id)) pool.set(movie.id, movie)
    }
    for (const item of context.evidence) if (context.savedIds.has(item.movie.id) && !pool.has(item.movie.id)) pool.set(item.movie.id, item.movie)
  }
  if (pool.size < 40) {
    const acclaimed = await getTopRatedMovies().then(response => response.results).catch(() => [])
    for (const listing of acclaimed) if (!pool.has(listing.id)) pool.set(listing.id, factsFromListing(listing))
  }

  const score = (models: TasteModel[], movie: MovieFacts) => members.map(({ context }, index) => {
    const rating = context.ratings.get(movie.id)
    const seen = context.watchedIds.has(movie.id)
    const shared = sharing.get(context.userId) ?? { ratings: false, watchlist: false }
    // A film can be "watched" through a rating or through the watchlist.
    const shareSeen = shared.ratings && (rating !== undefined || shared.watchlist)
    const favorite = seen && context.favorites.some(item => item.id === movie.id)
    return {
      userId: context.userId,
      // A private rating is never sent, not even dressed up as a match.
      match: (shared.ratings ? rating ?? (favorite ? 95 : null) : null) ?? scoreForContext(context, models[index], movie).score.match,
      seen: seen && shareSeen,
      wants: context.savedIds.has(movie.id) && shared.watchlist,
      // Private history looks like any other boundary, so it cannot be told apart.
      blocked: (seen && !shareSeen) || !isAllowed(context, movie, { allowClassics: context.savedIds.has(movie.id) }),
    }
  })

  const today = new Date().toISOString().slice(0, 10)
  const firstModels = members.map(member => buildTasteModel(member.evidence))
  const shortlist = [...pool.values()]
    // Saved films may still lack details here; they are checked again below.
    .filter(movie => movie.posterPath && movie.releaseDate && movie.releaseDate <= today && (movie.voteCount >= MIN_VOTES || movie.voteCount === 0))
    .map(movie => {
      const fits = score(firstModels, movie)
      const unseen = fits.every(member => !member.seen)
      return { movie, unseen, value: groupFit(fits.map(member => member.match)) + (fits.some(member => member.wants) ? 25 : 0) }
    })
    .sort((a, b) => b.value - a.value)
  // Rewatches are optional in the planner, so they may not crowd out new films.
  const chosen = [
    ...shortlist.filter(item => item.unseen).slice(0, MAX_CANDIDATES - 15),
    ...shortlist.filter(item => !item.unseen).slice(0, 15),
  ]

  const details = await mapLimited(chosen, CONCURRENCY, item => getMovieTasteFacts(item.movie.id))
  const movies = chosen.map((item, index) => {
    const result = details[index]
    return result.status === 'fulfilled' ? result.value.facts : item.movie
  })
  const models = members.map(member => buildTasteModel(member.evidence, movies))
  return movies.map(movie => ({
    tmdbId: movie.id,
    title: movie.title,
    posterPath: movie.posterPath,
    releaseDate: movie.releaseDate,
    genreIds: movie.genreIds,
    runtime: movie.runtime,
    voteAverage: movie.voteAverage || null,
    moods: moodFit(movie, vibeOf(movie)),
    members: score(models, movie),
  }))
}

async function loadContexts(userIds: string[]): Promise<TasteContext[]> {
  const contexts = await Promise.all(userIds.map(loadTasteContext))
  return contexts.filter((context): context is TasteContext => context !== null)
}

function topGenres(context: TasteContext): string[] {
  const totals = new Map<number, number>()
  for (const { movie, weight } of context.evidence) {
    if (weight <= 0) continue
    for (const id of movie.genreIds) totals.set(id, (totals.get(id) ?? 0) + weight)
  }
  return [...totals].sort((a, b) => b[1] - a[1]).flatMap(([id]) => GENRE_NAMES[id] ? [GENRE_NAMES[id]] : []).slice(0, 3)
}

export async function getMovieNightSeed(userId: string): Promise<MovieNightSeed> {
  const friendships = await prisma.friendship.findMany({
    where: { OR: [{ userAId: userId }, { userBId: userId }] },
    select: { userAId: true, userBId: true },
    orderBy: { createdAt: 'desc' },
    take: MAX_FRIENDS,
  })
  const ids = [userId, ...friendships.map(row => row.userAId === userId ? row.userBId : row.userAId)]
  const [users, contexts, sharing] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true, avatarUrl: true } }),
    loadContexts(ids),
    loadSharing(userId, ids),
  ])

  const participants: MovieNightParticipant[] = contexts.flatMap(context => {
    const user = users.find(row => row.id === context.userId)
    return user ? [{ ...user, isViewer: user.id === userId, topGenres: topGenres(context), signals: context.evidence.length }] : []
  })
  return { viewerId: userId, participants, candidates: await scoreGroup(contexts, sharing), generatedAt: new Date().toISOString() }
}

/**
 * Build a ballot for exactly these members, using the room's saved filters.
 * Only combined scores and unnamed notes leave this function, because people in
 * a room may not know each other.
 */
export async function buildGroupBallot(userIds: string[], filters: GroupFilters) {
  const contexts = await loadContexts(userIds)
  const candidates = await scoreGroup(contexts, new Map(userIds.map(id => [id, { ratings: true, watchlist: true }])))
  return buildBallot(rankForGroup(candidates, contexts.map(context => context.userId), filters), BALLOT_SIZE)
    .map(pick => ({ ...pick.candidate, groupFit: pick.groupFit, explanation: describeGroupPick(pick) }))
}
