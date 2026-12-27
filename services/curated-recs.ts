/**
 * Builds the shelves in the recommendation center and dashboard. All films come
 * from one ranking (services/taste-engine.ts); a shelf is a different cut of
 * that ranking, never a different idea of what the member likes.
 */

import { prisma } from '@/lib/db'
import { diversify } from '@/lib/recommender/engine'
import {
  explainScore,
  factsFromListing,
  isAllowed,
  loadTasteContext,
  rankForContext,
  scoreForContext,
  type RankedMovie,
  type TasteContext,
} from './taste-engine'
import { getFilmGraph } from './film-graph'
import { recordExposures } from './recommendation-learning'
import { getTopRatedMovies } from './tmdb'
import type { DNAScores, RecommendationMood } from '@/types'

// ─── Public types ──────────────────────────────────────────────────────────────

export type RecGroup =
  | 'we-think-youd-like'
  | 'similar-to-favorites'
  | 'dna-based-picks'
  | 'expand-your-taste'
  | 'rediscover-classics'

export interface MatchedTrait {
  trait:       string   // e.g. "Complexity"
  icon:        string   // emoji
  yourScore:   number   // user's DNA score on this trait
  movieScore:  number   // movie's DNA score on this trait
}

export interface MatchedRating {
  title: string
  score: number
}

export interface EnrichedRec {
  tmdbId:           number
  title:            string
  posterPath:       string | null
  releaseDate:      string | null
  voteAverage:      number
  genreIds:         number[]
  matchScore:       number   // 0-100
  group:            RecGroup
  explanation:      string   // one compelling sentence
  /** Identifies this showing, so the ranking can learn. Absent when opted out. */
  exposureId?:      string
  // Attribution (used by Why? modal)
  matchedFavorites: string[]       // "Because you liked …"
  matchedRatings:   MatchedRating[] // "Because you rated …"
  matchedLikedPicks: string[]      // positive recommendation feedback
  matchedGenres:    string[]       // genres the user prefers that appear in this film
  matchedTraits:    MatchedTrait[] // DNA dimensions that align
  ratingInsight:    string | null  // e.g. "You rate sci-fi films 83/100 on average"
  // Group-specific extras
  similarToTitle?:  string   // "Similar To Favorites" — which favorite drove this
  expandGenre?:     string   // "Expand Taste": the unfamiliar genre this opens up
  classicEra?:      string   // "Rediscover Classics" — decade label
}

export interface CuratedRecGroups {
  nextFavorite:       EnrichedRec | null        // single highest-confidence pick
  weThinkYoudLike:    EnrichedRec[]
  similarToFavorites: EnrichedRec[]
  dnaBasedPicks:      EnrichedRec[]             // pure DNA / top-trait driven
  expandYourTaste:    EnrichedRec[]
  rediscoverClassics: EnrichedRec[]
  // Per-trait context for the DNA section UI
  topTraits:          Array<{ label: string; icon: string; score: number }>
}

// ─── Constants ────────────────────────────────────────────────────────────────

const GENRE_ID_TO_NAME: Record<number, string> = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy',
  80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family',
  14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
  9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 10770: 'TV Movie',
  53: 'Thriller', 10752: 'War', 37: 'Western',
}

const DNA_META: Record<keyof DNAScores, { label: string; icon: string }> = {
  suspenseScore:        { label: 'Suspense',         icon: '⚡' },
  emotionalImpactScore: { label: 'Emotion',           icon: '❤️' },
  complexityScore:      { label: 'Complexity',        icon: '🧩' },
  humorScore:           { label: 'Humor',             icon: '😄' },
  realismScore:         { label: 'Realism',           icon: '🎯' },
  actionScore:          { label: 'Action',            icon: '💥' },
  darknessScore:        { label: 'Darkness',          icon: '🌑' },
}

const DNA_KEYS = Object.keys(DNA_META) as (keyof DNAScores)[]
const NEUTRAL: DNAScores = {
  suspenseScore: 5, emotionalImpactScore: 5, complexityScore: 5, humorScore: 5,
  realismScore: 5, actionScore: 5, darknessScore: 5,
}

const yearOf = (date: string | null) => Number(date?.slice(0, 4)) || 0

// ─── Main export ──────────────────────────────────────────────────────────────

export async function getCuratedRecs(
  userId: string,
  mood?: RecommendationMood,
  options: { record?: boolean } = {},
): Promise<CuratedRecGroups> {
  const [context, profile, acclaimed] = await Promise.all([
    loadTasteContext(userId),
    prisma.tasteProfile.findUnique({ where: { userId } }),
    Promise.allSettled([1, 2, 3].map(page => getTopRatedMovies(page))),
  ])
  if (!context) return empty()

  const userDNA: DNAScores = profile ?? NEUTRAL
  const { ranked, model } = await rankForContext(context, { mood })
  const used = new Set<number>()
  const available = () => ranked.filter(item => !used.has(item.movie.id))
  const take = (items: RankedMovie[]) => { items.forEach(item => used.add(item.movie.id)); return items }

  const shown = new Map<number, RankedMovie>()
  const present = (item: RankedMovie, group: RecGroup, extra: Partial<EnrichedRec> = {}): EnrichedRec => {
    shown.set(item.movie.id, item)
    const { movie, score, vibe } = item
    const because = score.because.slice(0, 3)
    const affinity = movie.genreIds
      .map(id => ({ id, signal: model.genreAffinity.get(id)?.signal ?? 0 }))
      .filter(genre => genre.signal > 0.05 && GENRE_ID_TO_NAME[genre.id])
      .sort((a, b) => b.signal - a.signal)
    const rated = context.evidence.filter(entry => entry.rating !== undefined && affinity[0] && entry.movie.genreIds.includes(affinity[0].id))
    return {
      tmdbId:            movie.id,
      title:             movie.title,
      posterPath:        movie.posterPath,
      releaseDate:       movie.releaseDate,
      voteAverage:       movie.voteAverage,
      genreIds:          movie.genreIds,
      matchScore:        score.match,
      group,
      explanation:       explainScore(item, model),
      matchedFavorites:  because.filter(link => link.kind === 'favorite' && link.rating === undefined).map(link => link.title),
      matchedRatings:    because.flatMap(link => link.rating === undefined ? [] : [{ title: link.title, score: link.rating }]),
      matchedLikedPicks: because.filter(link => link.kind === 'liked-pick').map(link => link.title),
      matchedGenres:     affinity.slice(0, 3).map(genre => GENRE_ID_TO_NAME[genre.id]),
      matchedTraits:     DNA_KEYS
        .filter(key => vibe[key] >= 6.5 && Math.abs(vibe[key] - userDNA[key]) < 2.5)
        .sort((a, b) => vibe[b] - vibe[a])
        .slice(0, 4)
        .map(key => ({
          trait: DNA_META[key].label,
          icon: DNA_META[key].icon,
          yourScore: Number(userDNA[key].toFixed(1)),
          movieScore: Number(vibe[key].toFixed(1)),
        })),
      // One or two ratings are an anecdote, not a pattern.
      ratingInsight: rated.length >= 3
        ? `You average ${Math.round(rated.reduce((sum, entry) => sum + entry.rating!, 0) / rated.length)}/100 on ${GENRE_ID_TO_NAME[affinity[0].id]} films across ${rated.length} ratings`
        : null,
      ...extra,
    }
  }

  const weThinkYoudLike = take(diversify(ranked, 8))

  // One pick per favourite, and only where that favourite really led to it.
  const similarToFavorites: EnrichedRec[] = []
  for (const favorite of context.favorites) {
    if (similarToFavorites.length >= 8) break
    const match = available()
      .map(item => ({ item, link: item.score.because.find(link => link.id === favorite.id) }))
      .filter(entry => entry.link)
      .sort((a, b) => (b.link!.strength + b.item.score.value) - (a.link!.strength + a.item.score.value))[0]
    if (!match) continue
    take([match.item])
    similarToFavorites.push(present(match.item, 'similar-to-favorites', { similarToTitle: favorite.title }))
  }

  // Films strongest in the member's defining traits, from the better half only.
  const topTraits = [...DNA_KEYS].sort((a, b) => userDNA[b] - userDNA[a]).slice(0, 3)
  const traitFit = (item: RankedMovie) => topTraits.reduce((sum, key) => sum + item.vibe[key], 0) / topTraits.length
  const contenders = available().slice(0, Math.max(24, Math.ceil(ranked.length / 3)))
  const dnaBasedPicks = take(contenders
    .filter(item => topTraits.filter(key => item.vibe[key] >= 6).length >= 2)
    .sort((a, b) => (b.score.value + traitFit(b) * 0.25) - (a.score.value + traitFit(a) * 0.25))
    .slice(0, 8))

  // Strong films in genres the member has barely touched.
  const familiarity = (id: number) => (model.genreAffinity.get(id)?.count ?? 0) / Math.max(model.evidence.length, 1)
  const expandYourTaste = diversify(
    available().filter(item => item.movie.genreIds.some(id => GENRE_ID_TO_NAME[id] && familiarity(id) < 0.15) && item.movie.voteAverage >= 6.8),
    8,
  ).map(item => {
    const genreId = item.movie.genreIds.filter(id => GENRE_ID_TO_NAME[id]).sort((a, b) => familiarity(a) - familiarity(b))[0]
    const link = item.score.because[0]
    used.add(item.movie.id)
    return present(item, 'expand-your-taste', {
      expandGenre: GENRE_ID_TO_NAME[genreId],
      explanation: `${GENRE_ID_TO_NAME[genreId]} is rare in your history. ${link ? `This one is linked to ${link.title}, so it should feel like an easy way in.` : 'This is one of its best-regarded films.'}`,
    })
  })

  // Pre-1990: classics the ranking already found, plus the acclaimed canon.
  const classics = new Map(available().filter(item => yearOf(item.movie.releaseDate) < 1990).map(item => [item.movie.id, item]))
  for (const result of acclaimed) {
    if (result.status !== 'fulfilled') continue
    for (const listing of result.value.results) {
      const movie = factsFromListing(listing)
      const year = yearOf(movie.releaseDate)
      if (classics.has(movie.id) || used.has(movie.id) || context.excludedIds.has(movie.id)) continue
      if (!movie.posterPath || year === 0 || year >= 1990 || movie.voteAverage < 7.5) continue
      if (!isAllowed(context, movie, { allowClassics: true })) continue
      classics.set(movie.id, scoreForContext(context, model, movie, { mood, allowClassics: true }))
    }
  }
  const rediscoverClassics = diversify(
    [...classics.values()].filter(item => item.movie.voteAverage >= 7).sort((a, b) => b.score.value - a.score.value), 8,
  ).map(item => present(item, 'rediscover-classics', { classicEra: `${Math.floor(yearOf(item.movie.releaseDate) / 10) * 10}s` }))

  const groups: CuratedRecGroups = {
    nextFavorite:       weThinkYoudLike[0] ? present(weThinkYoudLike[0], 'we-think-youd-like') : null,
    weThinkYoudLike:    weThinkYoudLike.map(item => present(item, 'we-think-youd-like')),
    similarToFavorites,
    dnaBasedPicks:      dnaBasedPicks.map(item => present(item, 'dna-based-picks')),
    expandYourTaste,
    rediscoverClassics,
    topTraits: profile
      ? topTraits.map(key => ({ ...DNA_META[key], score: Number(userDNA[key].toFixed(1)) }))
      : [],
  }
  return options.record ? withExposures(context, groups, shown) : groups
}

const SHELVES = ['weThinkYoudLike', 'similarToFavorites', 'dnaBasedPicks', 'expandYourTaste', 'rediscoverClassics'] as const

/** Record each shelf in display order and give every pick its exposure ID. */
async function withExposures(
  context: TasteContext, groups: CuratedRecGroups, shown: Map<number, RankedMovie>,
): Promise<CuratedRecGroups> {
  const films = SHELVES.flatMap(shelf => groups[shelf].flatMap((rec, position) => {
    const item = shown.get(rec.tmdbId)
    return item ? [{ tmdbId: rec.tmdbId, surface: shelf, position, value: item.shippedValue, parts: item.score.parts }] : []
  }))
  const ids = await recordExposures(context.userId, films, context.ranker, (await getFilmGraph()).version)
  const label = (rec: EnrichedRec, shelf: string) => ({ ...rec, exposureId: ids.get(`${shelf}:${rec.tmdbId}`) })
  const labelled = { ...groups }
  for (const shelf of SHELVES) labelled[shelf] = groups[shelf].map(rec => label(rec, shelf))
  // The hero is the first pick of the first shelf, so they share an exposure.
  labelled.nextFavorite = groups.nextFavorite && label(groups.nextFavorite, SHELVES[0])
  return labelled
}

function empty(): CuratedRecGroups {
  return {
    nextFavorite: null, weThinkYoudLike: [], similarToFavorites: [], dnaBasedPicks: [],
    expandYourTaste: [], rediscoverClassics: [], topTraits: [],
  }
}
