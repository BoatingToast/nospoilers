/**
 * The taste engine: one dependency-free scorer behind every recommendation
 * surface (shelves, saved recommendations, personas, Movie Night).
 *
 * It asks separate questions about a film and keeps the answers apart, so that
 * explanations can only cite signals that really moved the score and the live
 * learner can correct each one on its own:
 *
 *   connections  Do films this person loved lead to it, and do films they
 *                disliked lead to it? (TMDb's recommendation graph, both ways)
 *   readers      What does our own film graph add to that? (lib/recommender/
 *                film-graph.ts, built from public reading behaviour)
 *   content      Does it share directors, cast, themes and genres with films
 *                they loved or disliked?
 *   genres       How do they rate its genres compared with their own average?
 *   quality      How well is it regarded, trusting small vote counts less?
 *   familiarity  How widely known is it? A mild tie-breaker, not a goal.
 */

import type { FilmLink } from './film-graph'

export type EvidenceKind = 'favorite' | 'rating' | 'liked-pick' | 'watchlist' | 'disliked-pick'

export interface MovieFacts {
  id: number
  title: string
  posterPath: string | null
  releaseDate: string | null
  genreIds: number[]
  voteAverage: number
  voteCount: number
  popularity: number
  language: string | null
  runtime: number | null
  /** The fields below need a detail request, so shortlisted films only. */
  keywords?: string[]
  directors?: string[]
  cast?: string[]
  /** Ordered TMDb "recommendations" for this film. */
  recommendedIds?: number[]
  /** Ordered TMDb "similar" films, a looser signal than recommendations. */
  similarIds?: number[]
  /** Films this one leads to in our own graph. Available without a request. */
  graphLinks?: FilmLink[]
}

export interface TasteEvidence {
  movie: MovieFacts
  kind: EvidenceKind
  /** Signed strength: 1 is a favourite, 0 is indifference, -1 is a strong dislike. */
  weight: number
  /** The member's own 1-100 rating, when there is one. */
  rating?: number
}

export interface Connection {
  id: number
  title: string
  kind: EvidenceKind
  rating?: number
  strength: number
  sharedDirectors: string[]
  sharedCast: string[]
  /** Readers really do move directly between the two films. */
  readTogether: boolean
}

export interface ScoreParts {
  connections: number
  readers: number
  content: number
  genres: number
  quality: number
  familiarity: number
}

export interface TasteScore {
  /** Unbounded ranking value. Compare within one person only. */
  value: number
  /** 1-99, for display. */
  match: number
  parts: ScoreParts
  /** Loved films that led here, strongest first. */
  because: Connection[]
}

interface Fingerprint {
  genres: Set<number>
  keywords: Map<string, number>
  norm: number
  directors: Set<string>
  cast: Set<string>
}

export interface TasteModel {
  evidence: TasteEvidence[]
  fingerprints: Fingerprint[]
  genreAffinity: Map<number, { signal: number; count: number }>
  /** Film id -> which evidence films lead to it, and how strongly. */
  incoming: Map<number, Map<number, number>>
  /** The same, through our own film graph. */
  graphIncoming: Map<number, Map<number, number>>
  keywordWeight: (keyword: string) => number
}

/**
 * Weights were chosen by ablation on replayed viewing histories, see
 * docs/recommendation-engine.md. Being widely known counts slightly in a film's
 * favour: an earlier version penalised it and was measurably less accurate.
 */
export const WEIGHTS = {
  connections: 1, disliked: 0.2, content: 0.15, dislikedContent: 0.1, genres: 1, quality: 0.2, familiarity: 0.07,
}
/** Mirrors LINK_CLICKS in film-graph.ts; this module has no runtime imports. */
const LINK_CLICKS = 1
const CATALOG_MEAN = 6.4
const TRUST_VOTES = 250
const TYPICAL_LOG_VOTES = 3.5
/** Reasons need at least this much support before the UI may name a film. */
const MIN_CONNECTION = 0.3

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const rankWeight = (rank: number) => 1 / Math.log2(rank + 2)

/** Keep absolute likes and dislikes meaningful even with a narrow rating range. */
export function ratingWeights(scores: number[]): number[] {
  const mean = scores.reduce((sum, score) => sum + score, 0) / Math.max(1, scores.length)
  const variance = scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) / Math.max(1, scores.length)
  const spread = Math.max(8, Math.sqrt(variance))
  // A member's scale is informative only when they use different scores.
  const relativeShare = Math.min(0.7, Math.max(0, scores.length - 2) * 0.1) * Math.min(1, variance / 64)
  return scores.map(score => {
    const absolute = clamp((score - 60) / 35, -1, 1)
    const relative = clamp((score - mean) / spread, -1, 1)
    return absolute * (1 - relativeShare) + relative * relativeShare
  })
}

/** Average rating pulled toward the catalog mean until enough people voted. */
export function trustedRating(voteAverage: number, voteCount: number): number {
  return (voteAverage * voteCount + CATALOG_MEAN * TRUST_VOTES) / (voteCount + TRUST_VOTES)
}

function fingerprint(movie: MovieFacts, keywordWeight: (keyword: string) => number): Fingerprint {
  const keywords = new Map((movie.keywords ?? []).map(word => [word, keywordWeight(word)]))
  return {
    genres: new Set(movie.genreIds),
    keywords,
    norm: Math.sqrt([...keywords.values()].reduce((sum, weight) => sum + weight ** 2, 0)),
    directors: new Set(movie.directors),
    cast: new Set(movie.cast?.slice(0, 6)),
  }
}

/**
 * Compile a person's evidence into a reusable model. `context` is any other
 * set of detailed films; it only teaches the model which keywords are common.
 */
export function buildTasteModel(evidence: TasteEvidence[], context: MovieFacts[] = []): TasteModel {
  const incoming: TasteModel['incoming'] = new Map()
  const graphIncoming: TasteModel['incoming'] = new Map()
  const genreTotals = new Map<number, { total: number; count: number }>()

  const documents = new Map<string, number>()
  const detailed = [...evidence.map(item => item.movie), ...context].filter(movie => movie.keywords)
  for (const movie of detailed) {
    for (const keyword of new Set(movie.keywords)) documents.set(keyword, (documents.get(keyword) ?? 0) + 1)
  }
  const keywordWeight = (keyword: string) =>
    Math.max(0.1, Math.log((detailed.length + 2) / ((documents.get(keyword) ?? 0) + 0.5)))

  evidence.forEach((item, index) => {
    const link = (target: TasteModel['incoming'], id: number, strength: number) => {
      const links = target.get(id) ?? new Map<number, number>()
      links.set(index, (links.get(index) ?? 0) + strength)
      target.set(id, links)
    }
    item.movie.recommendedIds?.forEach((id, rank) => link(incoming, id, rankWeight(rank)))
    item.movie.similarIds?.forEach((id, rank) => link(incoming, id, rankWeight(rank) * 0.3))
    item.movie.graphLinks?.forEach(({ id, strength }) => link(graphIncoming, id, strength))

    for (const genreId of new Set(item.movie.genreIds)) {
      const current = genreTotals.get(genreId) ?? { total: 0, count: 0 }
      current.total += item.weight
      current.count += 1
      genreTotals.set(genreId, current)
    }
  })

  // Shrink sparse observations toward neutral. A genre cannot earn a
  // positive signal from dislikes alone, even for a very harsh rater.
  const average = evidence.reduce((sum, item) => sum + item.weight, 0) / Math.max(evidence.length, 1)
  const genreAffinity = new Map([...genreTotals].map(([id, { total, count }]) => [id, {
    signal: (total - average * Math.abs(total) * 0.65) / (count + 4),
    count,
  }]))

  return {
    evidence,
    fingerprints: evidence.map(item => fingerprint(item.movie, keywordWeight)),
    genreAffinity,
    incoming,
    graphIncoming,
    keywordWeight,
  }
}

function shared<T>(a: Set<T>, b: Set<T>): T[] {
  return a.size && b.size ? [...a].filter(value => b.has(value)) : []
}

/** Content similarity between two films, 0 to roughly 1.8. */
function compare(a: Fingerprint, b: Fingerprint) {
  const sharedKeywords = [...a.keywords.keys()].filter(word => b.keywords.has(word))
  const dot = sharedKeywords.reduce((sum, word) => sum + (a.keywords.get(word) ?? 0) ** 2, 0)
  const sharedDirectors = shared(a.directors, b.directors)
  const sharedCast = shared(a.cast, b.cast)
  const sharedGenres = shared(a.genres, b.genres).length
  const genreUnion = a.genres.size + b.genres.size - sharedGenres
  return {
    value: (dot > 0 ? dot / (a.norm * b.norm) : 0) * 1.2
      + (sharedDirectors.length > 0 ? 0.35 : 0)
      + Math.min(2, sharedCast.length) * 0.12
      + (genreUnion > 0 ? sharedGenres / genreUnion : 0) * 0.25,
    // Only the count leaves this function: TMDb keywords can contain spoilers.
    sharedKeywordCount: sharedKeywords.length,
    sharedDirectors,
    sharedCast,
  }
}

const strongest = (values: number[]) =>
  values.sort((a, b) => b - a).slice(0, 4).reduce((sum, value) => sum + value, 0)

/**
 * Convert a ranking value to the percentage shown in the UI. It tracks how
 * often people with that value went on to like the film, so 80% should mean
 * roughly "four in five", not "close to the top of our internal scale".
 */
export function matchPercent(value: number): number {
  return Math.round(clamp(100 / (1 + Math.exp(-(value - 0.45))), 1, 99))
}

/** Shift a score by stated preferences or tonight's mood. */
export function adjustScore(score: TasteScore, adjustment: number): TasteScore {
  const value = score.value + adjustment
  return { ...score, value, match: matchPercent(value) }
}

/** Score any film for one person. */
export function scoreMovie(model: TasteModel, movie: MovieFacts): TasteScore {
  const candidate = fingerprint(movie, model.keywordWeight)
  const incoming = model.incoming.get(movie.id)
  const graphIncoming = model.graphIncoming.get(movie.id)
  const loved = { links: 0, graph: 0 }
  const disliked = { links: 0, graph: 0 }
  const lovedContent: number[] = []
  const dislikedContent: number[] = []
  const because: Connection[] = []

  model.evidence.forEach((item, index) => {
    if (item.weight === 0 || item.movie.id === movie.id) return
    const back = movie.recommendedIds?.indexOf(item.movie.id) ?? -1
    const edge = (incoming?.get(index) ?? 0) + (back >= 0 ? rankWeight(back) * 0.8 : 0)
    const graph = graphIncoming?.get(index) ?? 0
    const content = compare(model.fingerprints[index], candidate)
    const strength = Math.abs(item.weight)

    if (item.weight < 0) {
      disliked.links += edge * strength
      disliked.graph += graph * strength
      dislikedContent.push(content.value * strength)
      return
    }
    loved.links += edge * strength
    loved.graph += graph * strength
    lovedContent.push(content.value * strength)
    const support = (edge + graph + content.value) * strength
    if (support >= MIN_CONNECTION && (edge > 0 || graph > 0 || content.sharedDirectors.length > 0 || content.sharedKeywordCount > 1)) {
      because.push({
        id: item.movie.id,
        title: item.movie.title,
        kind: item.kind,
        rating: item.rating,
        strength: support,
        sharedDirectors: content.sharedDirectors,
        sharedCast: content.sharedCast,
        readTogether: item.movie.graphLinks?.some(link => link.id === movie.id && (link.support & LINK_CLICKS) > 0) ?? false,
      })
    }
  })

  const genreSignals = [...candidate.genres].map(id => model.genreAffinity.get(id)?.signal ?? 0)
  // Links saturate: a tenth reason to like a film adds less than the first.
  // `readers` is what the film graph adds on top of the connections.
  const extra = ({ links, graph }: typeof loved) => Math.log1p(links + graph) - Math.log1p(links)
  const parts: ScoreParts = {
    connections: (Math.log1p(loved.links) - Math.log1p(disliked.links) * WEIGHTS.disliked) * WEIGHTS.connections,
    readers: (extra(loved) - extra(disliked) * WEIGHTS.disliked) * WEIGHTS.connections,
    content: strongest(lovedContent) * WEIGHTS.content - strongest(dislikedContent) * WEIGHTS.dislikedContent,
    genres: genreSignals.length
      ? genreSignals.reduce((sum, value) => sum + value, 0) / genreSignals.length * WEIGHTS.genres
      : 0,
    quality: (trustedRating(movie.voteAverage, movie.voteCount) - CATALOG_MEAN) * WEIGHTS.quality,
    familiarity: (Math.log10(movie.voteCount + 1) - TYPICAL_LOG_VOTES) * WEIGHTS.familiarity,
  }
  const value = Object.values(parts).reduce((sum, part) => sum + part, 0)

  return { value, match: matchPercent(value), parts, because: because.sort((a, b) => b.strength - a.strength) }
}

function genreOverlap(a: number[], b: number[]): number {
  const union = new Set([...a, ...b]).size
  return union === 0 ? 0 : a.filter(id => b.includes(id)).length / union
}

/**
 * Rerank so a shelf is not eight versions of one film. Each pick gives up a
 * little value for repeating the genres or the source film of earlier picks.
 */
export function diversify<T extends { movie: MovieFacts; score: TasteScore }>(
  ranked: T[],
  limit: number,
  strength = 0.8,
): T[] {
  const remaining = ranked.slice(0, Math.max(limit * 5, 40))
  const picked: T[] = []
  while (remaining.length > 0 && picked.length < limit) {
    let best = 0
    let bestValue = -Infinity
    remaining.forEach((item, index) => {
      const source = item.score.because[0]?.id
      const repeat = picked.reduce((sum, other) => sum
        + genreOverlap(item.movie.genreIds, other.movie.genreIds) ** 2
        + (source !== undefined && other.score.because[0]?.id === source ? 0.5 : 0), 0)
      const value = item.score.value - strength * repeat / Math.max(2, picked.length)
      if (value > bestValue) {
        best = index
        bestValue = value
      }
    })
    picked.push(remaining.splice(best, 1)[0])
  }
  return picked
}
