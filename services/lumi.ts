import { prisma } from '@/lib/db'
import { fitsBrief, label, mergeTastes, mixCandidates, tastes, type Brief } from '@/lib/lumi'
import { deriveFacets, genreName } from '@/lib/taste/catalog'
import { computeBelief, FACET_IDS, ratingsPrior } from '@/lib/taste/engine'
import { buildTasteModel, diversify, adjustScore } from '@/lib/recommender/engine'
import { expandEvidence, loadTasteContext, factsFromListing, scoreForContext, isAllowed, mapLimited, tasteEvidence } from './taste-engine'
import type { MovieFacts } from '@/lib/recommender/engine'
import { loadRatedFilms, loadSaved } from './taste-reasons'
import { getMovieTasteFacts, getMoviesByGenre, getTrendingMovies } from './tmdb'

function features(movie: MovieFacts) {
  return deriveFacets({ ...movie, keywords: movie.keywords ?? [] }).facets
}

export async function lumiPicks(userId: string, brief: Brief, seen: number[], movieId?: number, discover = false, radar = false) {
  const where = { userId }
  const [context, rated, { saved }, queue, recommendations, reference] = await Promise.all([
    loadTasteContext(userId),
    loadRatedFilms(userId),
    loadSaved(userId),
    prisma.watchlistItem.findMany({
      where, orderBy: { addedAt: 'asc' },
      select: { tmdbId: true, status: true, addedAt: true, runtime: true, genreIds: true, title: true, releaseDate: true, posterPath: true, voteAverage: true },
    }),
    prisma.recommendation.findMany({
      where: { userId, feedback: null }, orderBy: { matchScore: 'desc' }, take: 80,
      select: { tmdbId: true },
    }),
    movieId ? getMovieTasteFacts(movieId) : null,
  ])
  if (!context) throw new Error('No member for this session')
  const savedKeys = context.savedTastes ?? []
  const preferences = mergeTastes(savedKeys, brief.tastes)
  const genreKeys = preferences.filter(key => typeof tastes[key as keyof typeof tastes] === 'number')
  const belief = computeBelief(ratingsPrior(rated), saved?.evidence ?? [])
  const blocked = new Set([...context.excludedIds, ...seen])
  if (brief.watchlist) {
    for (const id of context.savedIds) {
      if (!context.watchedIds.has(id) && !context.ratings.has(id)) blocked.delete(id)
    }
    for (const id of seen) blocked.add(id)
  }
  for (const film of context.evidence) {
    if (film.kind === 'disliked-pick' || film.kind === 'liked-pick') blocked.add(film.movie.id)
  }
  const waiting = new Map(queue.filter(item => item.status === 'want_to_watch').map(item => [item.tmdbId, item]))
  const eligible = [...waiting.values()].filter(item => !blocked.has(item.tmdbId) &&
    (!brief.limit || !item.runtime || item.runtime < brief.limit))
  const requested = brief.tastes.filter(key => typeof tastes[key as keyof typeof tastes] === 'number')
  const genres = (requested.length ? requested : genreKeys).map(key => Number(tastes[key as keyof typeof tastes]))
  const rotation = radar ? Math.floor(seen.length / 3) : 0
  const genre = genres.length ? genres[rotation % genres.length] : undefined
  const [expanded, catalog, trending] = await Promise.all([
    expandEvidence(context, 4),
    !reference && !brief.watchlist && genre ? getMoviesByGenre(genre, 1 + Math.floor(rotation / genres.length) % 6).catch(() => null) : null,
    !reference && !brief.watchlist ? getTrendingMovies().catch(() => null) : null,
  ])
  const today = new Date().toISOString().slice(0, 10)
  const listings = [...(catalog?.results ?? []), ...(trending?.results ?? []), ...(reference?.related ?? [])]
    .filter(movie => !movie.adult && movie.release_date && movie.release_date <= today)
  const local = new Map(expanded.pool)
  for (const movie of listings) if (!local.has(movie.id)) local.set(movie.id, factsFromListing(movie))
  const evidence = [...expanded.evidence]
  if (reference) {
    const other = evidence.findIndex(item => item.movie.id === reference.facts.id)
    if (other !== -1) evidence.splice(other, 1)
    evidence.unshift({ movie: { ...reference.facts, graphLinks: [] }, weight: 1, kind: 'liked-pick' })
  }
  const model = buildTasteModel(evidence, [...local.values()])
  const scoring = { preferences: context.preferences, ranker: context.ranker }
  const allowed = (movie: MovieFacts) => isAllowed(scoring, movie, { allowClassics: true })
  const anchor = reference?.facts
  const anchorFacets = anchor && features(anchor)
  function rank(movie: MovieFacts) {
    if (!allowed(movie)) return null
    const base = scoreForContext(scoring, model, movie, { allowClassics: true })
    const facets = features(movie)
    const reasons: string[] = []
    let score = base.score.value
    const link = base.score.because[0]
    if (link) reasons.push(link.id === anchor?.id ? 'Similar to ' + link.title
      : link.rating !== undefined ? 'Linked to ' + link.title + ' · rated ' + link.rating + '/100'
        : link.kind === 'liked-pick' ? 'Like your pick ' + link.title : 'Connected to ' + link.title)
    const item = waiting.get(movie.id)
    if (item) {
      const days = Math.floor((Date.now() - item.addedAt.getTime()) / 86400000)
      score += Math.min(days / 365, 1)
      reasons.push(days ? days + 'd on your watchlist' : 'On your watchlist')
    }
    for (const key of preferences) {
      const value = tasteEvidence(movie, facets, key)
      const current = brief.tastes.includes(key)
      const negative = key.startsWith('-')
      score += (negative ? -1 : 1) * value * (current ? 3 : 0.8)
      if (!negative && value >= 0.4) reasons.push((current ? 'Requested' : 'Saved') + ' · ' + key)
    }
    let strongest = 0
    let reason = ''
    for (const facet of FACET_IDS) {
      const match = facets[facet] * belief[facet].mean
      if (belief[facet].explicitCount) score += match * 1.2
      if (match > strongest && match > 0.06) {
        strongest = match
        reason = (belief[facet].explicitCount ? 'Taste Lab' : 'Ratings') + ' · ' + facet
      }
      if (anchorFacets) score += 0.6 * facets[facet] * anchorFacets[facet]
    }
    if (reason) reasons.push(reason)
    if (!reasons.length && base.score.parts.quality > 0) reasons.push('Strong audience ratings')
    const detail = [movie.runtime && movie.runtime + ' min', movie.genreIds.map(genreName).filter(Boolean).slice(0, 2).join(' / '),
      ...reasons.slice(0, 3)].filter(Boolean).join(' · ')
    return { movie, id: movie.id, title: movie.title, posterPath: movie.posterPath, year: Number(movie.releaseDate?.slice(0, 4)) || 0, detail, score: adjustScore(base.score, score - base.score.value) }
  }

  if (anchor) blocked.add(anchor.id)
  if (brief.watchlist) {
    local.clear()
    for (const item of eligible) local.set(item.tmdbId, {
      id: item.tmdbId, title: item.title, runtime: item.runtime, genreIds: item.genreIds,
      releaseDate: item.releaseDate, posterPath: item.posterPath, language: null,
      voteAverage: item.voteAverage ?? 0, voteCount: 0, popularity: 0,
    })
  }
  const shortlist = (movies: MovieFacts[]) => movies.map(rank).filter(item => item !== null)
    .sort((a, b) => b.score.value - a.score.value || a.id - b.id)
  // Unknown runtimes are allowed through the first pass only. Hydrate before enforcing the cap.
  const eligibleFilms = [...local.values()].filter(movie => !blocked.has(movie.id) &&
    (!movie.releaseDate || movie.releaseDate <= today) &&
    fitsBrief(brief, movie.genreIds, movie.runtime ?? (brief.limit ? 1 : null)))
  const initial = shortlist(eligibleFilms)
  const allowedIds = new Set(initial.map(item => item.id))
  const listing = (movies: typeof listings) => movies.filter(movie => allowedIds.has(movie.id)).map(movie => movie.id)
  const sources = reference ? [listing(reference.related)]
    : [listing(catalog?.results ?? []), initial.map(item => item.id),
      [...expanded.pool.keys()].filter(id => allowedIds.has(id)),
      recommendations.map(item => item.tmdbId), listing(trending?.results ?? [])]
  const ids = brief.watchlist ? initial.map(item => item.id) : mixCandidates(sources, blocked, 24)
  const enrich = ids.slice(0, brief.watchlist ? 12 : 24)
  const details = await mapLimited(enrich, 5, getMovieTasteFacts)
  for (const result of details) {
    if (result.status === 'fulfilled' && enrich.includes(result.value.facts.id)) local.set(result.value.facts.id, result.value.facts)
  }
  const candidates = ids.flatMap(id => {
    const movie = local.get(id)
    if (!movie || !fitsBrief(brief, movie.genreIds, movie.runtime)) return []
    if (!brief.watchlist && (!movie.releaseDate || movie.releaseDate > today)) return []
    return [movie]
  })
  const ranked = shortlist(candidates).filter(candidate => {
    if (!radar) return true
    const facets = features(candidate.movie)
    return brief.tastes.every(key => {
      const target = tastes[key.replace(/^-/, '') as keyof typeof tastes]
      if (typeof target === 'number') return true // handled by fitsBrief
      const signal = tasteEvidence(candidate.movie, facets, key)
      return key.startsWith('-') ? signal < 0.45 : signal >= 0.25
    })
  })
  const films = diversify(ranked, discover ? 8 : brief.count ?? 3)
    .map(({ id, title, year, detail, posterPath }) => ({ id, title, year, detail, posterPath }))
  return { films, anchor: anchor?.title }
}

export async function pacingCheck(userId: string, id: number) {
  const [{ facts }, rated, memory, { saved }] = await Promise.all([
    getMovieTasteFacts(id), loadRatedFilms(userId), prisma.lumiMemory.findUnique({ where: { userId } }), loadSaved(userId),
  ])
  const pace = features(facts).momentum
  const reference = rated.find(film => film.tmdbId !== id && film.score < 60 && Math.abs(film.facets.momentum - pace) < 0.18)
  const belief = computeBelief(ratingsPrior(rated), saved?.evidence ?? [])
  const preference = memory?.preferences.find(key => key.endsWith('fast pacing'))
  const signal = preference ? label(preference) : belief.momentum.weight > 4
    ? (belief.momentum.mean > 0 ? 'Faster pacing' : 'Slower pacing') : null
  const estimate = pace >= 0.45 ? 'brisk' : pace >= 0.2 ? 'moderate' : 'unhurried'
  return { content: [
    facts.title + (facts.runtime ? ' (' + facts.runtime + ' min)' : '') + ' looks ' + estimate + '.',
    signal && 'Your pacing preference: ' + signal + '.',
    reference && 'It has similar pacing cues to ' + reference.title + ', which you rated ' + reference.score + '/100.',
    signal && !signal.startsWith('Less') && pace < 0.2 && 'If slow starts bother you, I’d lean toward a faster pick.',
    'I’m estimating pace from runtime, genre and catalog tags.',
  ].filter(Boolean).join(' ') }
}
