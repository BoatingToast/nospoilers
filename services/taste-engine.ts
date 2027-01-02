import { dnaAlignment } from './dna-v2'
import { tastes } from '@/lib/lumi'
import { deriveFacets } from '@/lib/taste/catalog'
import { prisma } from '@/lib/db'
import {
  isCandidateAllowed,
  preferenceScoreAdjustment,
  type RecommendationPreferenceProfile,
} from '@/lib/recommendation-preferences'
import {
  adjustScore,
  buildTasteModel,
  matchPercent,
  ratingWeights,
  scoreMovie,
  type MovieFacts,
  type TasteEvidence,
  type TasteModel,
  type TasteScore,
} from '@/lib/recommender/engine'
import type { FilmGraph } from '@/lib/recommender/film-graph'
import { getFilmGraph } from './film-graph'
import { computeMovieVibe } from './movie-vibe'
import { rankerFor, type MemberRanker } from './recommendation-learning'
import { getRecommendationPreferenceProfile } from './recommendation-preferences'
import { getMoviesByGenre, getMovieTasteFacts, getTopRatedMovies } from './tmdb'
import type { DNAScores, RecommendationMood, TMDbMovie } from '@/types'

/** Loved films whose TMDb connections are followed. */
const MAX_LOVED_ANCHORS = 24
/** Disliked films followed so their lookalikes can be pushed down. */
const MAX_DISLIKED_ANCHORS = 6
/** Every rating shapes genre taste, but only the strongest shape content taste. */
const MAX_EVIDENCE = 150
/** Films only our own graph found, fetched per loved film followed. */
const GRAPH_PICKS_PER_ANCHOR = 1.5
/** Candidates that earn a detail request before the final ranking. */
const SHORTLIST = 40
const THIN_POOL = 60
/** Stay below the TMDb client's own ceiling so other pages keep moving. */
const CONCURRENCY = 8
const MIN_VOTES = 80

const GENRE_IDS: Record<string, number> = {
  action: 28, adventure: 12, animation: 16, comedy: 35, crime: 80, documentary: 99,
  drama: 18, family: 10751, fantasy: 14, history: 36, horror: 27, music: 10402,
  mystery: 9648, romance: 10749, 'sci-fi': 878, thriller: 53, war: 10752, western: 37,
}

export function tasteEvidence(movie: MovieFacts, facets: ReturnType<typeof deriveFacets>['facets'], preference: string) {
  const target = tastes[preference.replace(/^-/, '') as keyof typeof tastes]
  if (typeof target === 'number') return Number(movie.genreIds.includes(target))
  if (target === 'score') return Number(movie.keywords?.some(k => /^(orchestral|orchestra|film score|soundtrack|classical music)$/.test(k)))
  return facets[target]
}

export interface TasteContext {
  dna?: DNAScores | null
  savedTastes?: string[]
  userId: string
  evidence: TasteEvidence[]
  /** Watched, rated, saved or already answered: never recommend again. */
  excludedIds: Set<number>
  /** Definitely watched, as opposed to saved or dismissed. */
  watchedIds: Set<number>
  savedIds: Set<number>
  ratings: Map<number, number>
  preferences: RecommendationPreferenceProfile
  genreIds: number[]
  favorites: { id: number; title: string }[]
  ranker: MemberRanker
}

export interface RankedMovie {
  movie: MovieFacts
  score: TasteScore
  /** The value before any learned correction, which is what learning needs. */
  shippedValue: number
  vibe: DNAScores
}

export async function mapLimited<T, R>(values: T[], limit: number, work: (value: T) => Promise<R>) {
  const results = new Array<PromiseSettledResult<R>>(values.length)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (cursor < values.length) {
      const index = cursor++
      try {
        results[index] = { status: 'fulfilled', value: await work(values[index]) }
      } catch (reason) {
        results[index] = { status: 'rejected', reason }
      }
    }
  }))
  return results
}

export function factsFromListing(movie: TMDbMovie): MovieFacts {
  return {
    id: movie.id,
    title: movie.title,
    posterPath: movie.poster_path,
    releaseDate: movie.release_date || null,
    genreIds: movie.genre_ids ?? [],
    voteAverage: movie.vote_average ?? 0,
    voteCount: movie.vote_count ?? 0,
    popularity: movie.popularity ?? 0,
    language: movie.original_language ?? null,
    runtime: movie.runtime && movie.runtime > 0 ? movie.runtime : null,
  }
}

export function vibeOf(movie: MovieFacts): DNAScores {
  return computeMovieVibe({
    id: movie.id,
    genres: movie.genreIds.map(id => ({ id, name: '' })),
    runtime: movie.runtime,
    vote_average: movie.voteAverage,
    vote_count: movie.voteCount,
    popularity: movie.popularity,
    release_date: movie.releaseDate ?? '',
    original_language: movie.language ?? 'en',
  }, movie.keywords)
}

function asPreferenceCandidate(movie: MovieFacts) {
  return {
    genre_ids: movie.genreIds,
    release_date: movie.releaseDate,
    original_language: movie.language,
    popularity: movie.popularity,
    runtime: movie.runtime,
  }
}

export function isAllowed(
  context: Pick<TasteContext, 'preferences'>,
  movie: MovieFacts,
  options: { allowClassics?: boolean } = {},
): boolean {
  return isCandidateAllowed(asPreferenceCandidate(movie), context.preferences, options)
}

function isShowable(movie: MovieFacts): boolean {
  return Boolean(
    movie.posterPath && movie.title && movie.voteCount >= MIN_VOTES &&
    movie.releaseDate && movie.releaseDate <= new Date().toISOString().slice(0, 10),
  )
}

/** Read everything a member has told us, directly or through their activity. */
export async function loadTasteContext(userId: string): Promise<TasteContext | null> {
  const listing = { tmdbId: true, title: true, posterPath: true, releaseDate: true, genreIds: true } as const
  const [user, preferences, ranker] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        lumiMemory: { select: { preferences: true } },
        tasteProfile: true,
        preferences: { select: { genres: true } },
        onboardingMovies: { select: listing, orderBy: { addedAt: 'asc' } },
        topFiveMovies: { select: listing, orderBy: { position: 'asc' } },
        watchlistItems: {
          select: { ...listing, runtime: true, voteAverage: true, status: true, rating: true },
          orderBy: { addedAt: 'desc' },
        },
        movieRatings: {
          select: {
            ...listing, score: true, runtime: true, voteAverage: true, voteCount: true,
            popularity: true, originalLanguage: true, keywords: true,
          },
        },
        spoilerZoneMemberships: { select: { tmdbId: true } },
        recFeedback: {
          select: { feedback: true, recommendation: { select: listing } },
          orderBy: { createdAt: 'desc' },
        },
      },
    }),
    getRecommendationPreferenceProfile(userId),
    rankerFor(userId),
  ])
  if (!user) return null

  const evidence = new Map<number, TasteEvidence>()
  type Row = { tmdbId: number; title: string; posterPath: string | null; releaseDate: string | null }
  const facts = (row: Row, extra: Partial<MovieFacts> = {}): MovieFacts => ({
    id: row.tmdbId, title: row.title, posterPath: row.posterPath, releaseDate: row.releaseDate,
    genreIds: [], voteAverage: 0, voteCount: 0, popularity: 0, language: null, runtime: null, ...extra,
  })

  // Weakest claims first: later, more explicit signals about a film replace them.
  for (const item of user.watchlistItems) {
    if (item.status === 'watched' && item.rating === null) continue
    evidence.set(item.tmdbId, item.rating === null
      ? { movie: facts(item, { genreIds: item.genreIds }), kind: 'watchlist', weight: 0.35 }
      : { movie: facts(item, { genreIds: item.genreIds }), kind: 'rating', weight: Math.max(-1, Math.min(1, (item.rating * 10 - 62) / 28)), rating: item.rating * 10 })
  }
  for (const { feedback, recommendation } of user.recFeedback) {
    const movie = facts(recommendation, { genreIds: recommendation.genreIds })
    if (feedback === 'liked') evidence.set(recommendation.tmdbId, { movie, kind: 'liked-pick', weight: 0.8 })
    if (feedback === 'not_interested') evidence.set(recommendation.tmdbId, { movie, kind: 'disliked-pick', weight: -0.6 })
  }
  const favorites = [...user.topFiveMovies, ...user.onboardingMovies]
  for (const movie of favorites) {
    evidence.set(movie.tmdbId, { movie: facts(movie, { genreIds: movie.genreIds }), kind: 'favorite', weight: 1 })
  }
  // A rating is the most precise thing a member can say, so it has the last
  // word, except that calling a film a favourite already implies a high score.
  const weights = ratingWeights(user.movieRatings.map(rating => rating.score))
  user.movieRatings.forEach((rating, index) => {
    const favorite = evidence.get(rating.tmdbId)?.kind === 'favorite'
    evidence.set(rating.tmdbId, {
      movie: facts(rating, {
        genreIds: rating.genreIds, runtime: rating.runtime, voteAverage: rating.voteAverage ?? 0,
        voteCount: rating.voteCount ?? 0, popularity: rating.popularity ?? 0,
        language: rating.originalLanguage, keywords: rating.keywords,
      }),
      kind: favorite && weights[index] > 0 ? 'favorite' : 'rating',
      weight: favorite && weights[index] > 0 ? 1 : weights[index],
      rating: rating.score,
    })
  })

  const watchedIds = new Set([
    ...favorites.map(movie => movie.tmdbId),
    ...user.movieRatings.map(rating => rating.tmdbId),
    ...user.watchlistItems.filter(item => item.status === 'watched').map(item => item.tmdbId),
    ...user.recFeedback.filter(row => row.feedback === 'watched').map(row => row.recommendation.tmdbId),
  ])

  return {
    userId,
    dna: user.tasteProfile,
    savedTastes: user.lumiMemory?.preferences ?? [],
    ranker,
    evidence: [...evidence.values()],
    excludedIds: new Set([
      ...watchedIds,
      ...user.watchlistItems.map(item => item.tmdbId),
      ...user.spoilerZoneMemberships.map(item => item.tmdbId),
      ...user.recFeedback.map(row => row.recommendation.tmdbId),
    ]),
    watchedIds,
    savedIds: new Set(user.watchlistItems.filter(item => item.status === 'want_to_watch').map(item => item.tmdbId)),
    ratings: new Map(user.movieRatings.map(rating => [rating.tmdbId, rating.score])),
    preferences,
    genreIds: (user.preferences?.genres ?? []).map(genre => GENRE_IDS[genre.toLowerCase()]).filter((id): id is number => Boolean(id)),
    favorites: [...new Map(favorites.map(movie => [movie.tmdbId, { id: movie.tmdbId, title: movie.title }])).values()],
  }
}

/** The unseen films our graph links most strongly to what this person loves. */
function graphPicks(graph: FilmGraph, evidence: TasteEvidence[], skip: Set<number>, limit: number): number[] {
  const totals = new Map<number, number>()
  for (const { movie, weight } of evidence) {
    if (weight === 0) continue
    for (const link of graph.links(movie.id)) {
      if (!skip.has(link.id)) totals.set(link.id, (totals.get(link.id) ?? 0) + link.strength * weight)
    }
  }
  return [...totals].filter(([, total]) => total > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, limit).map(([id]) => id)
}

/**
 * Follow the films that matter most to this person. Returns their evidence
 * with full details filled in, and every film those details point to.
 */
export async function expandEvidence(context: TasteContext, maxLoved = MAX_LOVED_ANCHORS) {
  const graph = await getFilmGraph()
  const byStrength = [...context.evidence].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
  // Reserve an anchor for recent explicit feedback, even when there are
  // already enough favorites to fill every metadata request.
  const selectAnchors = (positive: boolean, limit: number) => {
    const recent = context.evidence.find(item => item.kind === (positive ? 'liked-pick' : 'disliked-pick'))
    const chosen = byStrength.filter(item => positive ? item.weight > 0.2 : item.weight < -0.4).slice(0, limit)
    if (recent && limit > 1 && !chosen.includes(recent)) chosen[limit - 1] = recent
    return chosen
  }
  const loved = selectAnchors(true, maxLoved)
  const disliked = selectAnchors(false, Math.min(MAX_DISLIKED_ANCHORS, maxLoved))
  const anchors = [...loved, ...disliked]
  // The graph needs no requests of its own, so every rating can contribute.
  const picks = graphPicks(graph, byStrength, new Set([...context.excludedIds, ...context.evidence.map(item => item.movie.id)]),
    Math.ceil(anchors.length * GRAPH_PICKS_PER_ANCHOR))
  const lookups = await mapLimited([...anchors.map(item => item.movie.id), ...picks], CONCURRENCY, id => getMovieTasteFacts(id))
  const results = lookups.slice(0, anchors.length)

  const detailed = new Map<number, MovieFacts>()
  const pool = new Map<number, MovieFacts>()
  for (const pick of lookups.slice(anchors.length)) {
    if (pick.status === 'fulfilled') pool.set(pick.value.facts.id, pick.value.facts)
  }
  let available = anchors.length === 0
  results.forEach((result, index) => {
    if (result.status === 'rejected') return
    available = true
    detailed.set(anchors[index].movie.id, result.value.facts)
    if (anchors[index].weight <= 0) return
    for (const related of result.value.related) if (!pool.has(related.id)) pool.set(related.id, factsFromListing(related))
  })

  return {
    evidence: byStrength.slice(0, MAX_EVIDENCE).map(item => ({
      ...item, movie: { ...(detailed.get(item.movie.id) ?? item.movie), graphLinks: graph.links(item.movie.id) },
    })),
    pool,
    available,
  }
}

/** One person's score for one film, with their preferences and mood applied. */
export function scoreForContext(
  context: Pick<TasteContext, 'preferences' | 'ranker' | 'savedTastes' | 'dna'>,
  model: TasteModel,
  movie: MovieFacts,
  options: { mood?: RecommendationMood; allowClassics?: boolean } = {},
): RankedMovie {
  const vibe = vibeOf(movie)
  const score = scoreMovie(model, movie)
  const adjust = (mood?: RecommendationMood) => preferenceScoreAdjustment(asPreferenceCandidate(movie), context.preferences, {
    movieDNA: vibe,
    mood,
    sourceStrength: Math.min(1, 0.3 + (score.parts.connections + score.parts.readers) * 0.4),
    allowClassics: options.allowClassics,
  })
  // Points on the old -35..18 scale. Tonight's mood is a direct request, so it
  // counts for more than a slider set once during onboarding.
  const standing = Math.max(-35, adjust())
  const tonight = options.mood ? Math.max(-35, adjust(options.mood)) - standing : 0
  let memory = 0
  if (context.savedTastes?.length) {
    const facets = deriveFacets({ ...movie, keywords: movie.keywords ?? [] }).facets
    for (const key of context.savedTastes) {
      memory += (key.startsWith('-') ? -1 : 1) * tasteEvidence(movie, facets, key)
    }
  }
  // Bound the total effect so saved labels cannot overwhelm strong rating evidence.
  const saved = Math.max(-0.85, Math.min(0.85, memory * 0.45))
  // Give explicit mood requests priority over long-term taste.
  const dna = context.dna ? dnaAlignment(context.dna, vibe) : 0
  const moodRequested = options.mood && Object.values(options.mood).some(value => value !== 5)
  const shipped = adjustScore(score, standing / 18 + tonight / 8 + saved + dna * (moodRequested ? 0.5 : 1))
  return {
    movie, vibe, shippedValue: shipped.value,
    score: {
      ...shipped,
      value: shipped.value + context.ranker.explored(score.parts),
      match: matchPercent(shipped.value + context.ranker.expected(score.parts)),
    },
  }
}

export interface RankOptions {
  mood?: RecommendationMood
  /** Extra films to consider next to the ones reached through favourites. */
  extra?: MovieFacts[]
}

export interface Ranking {
  ranked: RankedMovie[]
  model: TasteModel
}

const byValue = (a: RankedMovie, b: RankedMovie) => b.score.value - a.score.value || a.movie.id - b.movie.id

/** The one ranking behind shelves, saved recommendations and personas. */
export async function rankForContext(context: TasteContext, options: RankOptions = {}): Promise<Ranking> {
  const { evidence, pool, available } = await expandEvidence(context)
  for (const movie of options.extra ?? []) if (!pool.has(movie.id)) pool.set(movie.id, movie)

  const eligible = () => [...pool.values()].filter(movie =>
    !context.excludedIds.has(movie.id) && isShowable(movie) && isAllowed(context, movie))
  let candidates = eligible()

  if (candidates.length < THIN_POOL) {
    const fallback = await Promise.allSettled([
      ...context.genreIds.slice(0, 3).map(id => getMoviesByGenre(id)),
      getTopRatedMovies(),
    ])
    if (!available && candidates.length === 0 && fallback.every(result => result.status === 'rejected')) {
      throw new Error('Recommendation catalog unavailable')
    }
    for (const result of fallback) {
      if (result.status !== 'fulfilled') continue
      for (const movie of result.value.results) if (!pool.has(movie.id)) pool.set(movie.id, factsFromListing(movie))
    }
    candidates = eligible()
  }

  const firstModel = buildTasteModel(evidence)
  const firstPass = candidates.map(movie => scoreForContext(context, firstModel, movie, options)).sort(byValue)
  const details = await mapLimited(firstPass.slice(0, SHORTLIST), CONCURRENCY, item => getMovieTasteFacts(item.movie.id))
  const shortlisted = new Map(details.flatMap(result => result.status === 'fulfilled' ? [[result.value.facts.id, result.value.facts] as const] : []))

  const model = buildTasteModel(evidence, [...shortlisted.values()])
  const ranked = firstPass.map(item => {
    const movie = shortlisted.get(item.movie.id)
    return movie ? scoreForContext(context, model, movie, options) : item
  }).sort(byValue)
  return { ranked, model }
}

const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

const GENRE_LABELS: Record<number, string> = {
  28: 'action', 12: 'adventure', 16: 'animated', 35: 'comedy', 80: 'crime', 99: 'documentary',
  18: 'drama', 10751: 'family', 14: 'fantasy', 36: 'historical', 27: 'horror', 10402: 'music',
  9648: 'mystery', 10749: 'romance', 878: 'sci-fi', 53: 'thriller', 10752: 'war', 37: 'western',
}

/**
 * A reason made only of signals that really raised the score. Shared themes are
 * never spelled out, because TMDb keywords routinely give plots away.
 */
export function explainScore({ movie, score }: Pick<RankedMovie, 'movie' | 'score'>, model: TasteModel): string {
  const [first, second] = score.because
  const describe = (item: typeof first) => item.rating !== undefined
    ? `${item.title}, which you rated ${item.rating}/100`
    : item.kind === 'watchlist' ? `${item.title}, which is on your watchlist`
      : item.kind === 'liked-pick' ? `${item.title}, a pick you liked`
        : `${item.title}, one of your favorites`

  if (first?.sharedDirectors.length) return `${list(first.sharedDirectors.slice(0, 2))} also directed ${describe(first)}.`
  if (first && second && second.strength > first.strength * 0.4) {
    return `Closely linked to both ${first.title} and ${second.title}, two films you go for.`
  }
  if (first?.readTogether) return `People who look up ${first.title} often look this one up next.`
  if (first?.sharedCast.length) return `Stars ${first.sharedCast[0]}, and is closely linked to ${describe(first)}.`
  if (first) return `Closely linked to ${describe(first)}.`

  const genre = movie.genreIds
    .map(id => ({ label: GENRE_LABELS[id], signal: model.genreAffinity.get(id)?.signal ?? 0 }))
    .filter(item => item.label && item.signal > 0.05)
    .sort((a, b) => b.signal - a.signal)[0]
  if (genre) return `A well-regarded ${genre.label} film, a genre you rate highly.`
  return 'One of the best-regarded films you have not told us about yet.'
}
