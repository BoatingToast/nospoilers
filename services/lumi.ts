import { prisma } from '@/lib/db'
import { label, mergeTastes, tastes, type Brief } from '@/lib/lumi'
import { deriveFacets, genreName } from '@/lib/taste/catalog'
import { computeBelief, FACET_IDS, ratingsPrior } from '@/lib/taste/engine'
import { preferenceScoreAdjustment } from '@/lib/recommendation-preferences'
import type { MovieFacts } from '@/lib/recommender/engine'
import { getRecommendationPreferenceProfile } from './recommendation-preferences'
import { loadRatedFilms, loadSaved } from './taste-reasons'
import { getMovieTasteFacts, getMoviesByGenre, getTrendingMovies } from './tmdb'

function features(movie: MovieFacts) {
  return deriveFacets({ ...movie, keywords: movie.keywords ?? [] }).facets
}

function evidence(movie: MovieFacts, facets: ReturnType<typeof features>, preference: string) {
  const target = tastes[preference.replace(/^-/, '') as keyof typeof tastes]
  if (typeof target === 'number') return Number(movie.genreIds.includes(target))
  if (target === 'score') return Number(movie.keywords?.some(k => /^(orchestral|orchestra|film score|soundtrack|classical music)$/.test(k)))
  return facets[target]
}

export async function lumiPicks(userId: string, brief: Brief, seen: number[], movieId?: number, discover = false) {
  const where = { userId }
  const [memory, rated, { saved }, profile, queue, history, recommendations, reference] = await Promise.all([
    prisma.lumiMemory.findUnique({ where }),
    loadRatedFilms(userId),
    loadSaved(userId),
    getRecommendationPreferenceProfile(userId),
    prisma.watchlistItem.findMany({
      where, orderBy: { addedAt: 'asc' },
      select: { tmdbId: true, status: true, addedAt: true, runtime: true, genreIds: true, title: true, releaseDate: true, posterPath: true, voteAverage: true },
    }),
    prisma.movieRating.findMany({ where, select: { tmdbId: true } }),
    prisma.recommendation.findMany({
      where, orderBy: { matchScore: 'desc' },
      select: { tmdbId: true, matchScore: true, feedback: { select: { feedback: true } } },
    }),
    movieId ? getMovieTasteFacts(movieId) : null,
  ])
  const savedKeys = memory?.preferences ?? []
  const preferences = mergeTastes(savedKeys, brief.tastes)
  const belief = computeBelief(ratingsPrior(rated), saved?.evidence ?? [])
  const blocked = new Set([...seen, ...history.map(item => item.tmdbId)])
  for (const item of queue) if (item.status !== 'want_to_watch') blocked.add(item.tmdbId)
  for (const item of recommendations) {
    if (['dismissed', 'not_interested', 'watched'].includes(item.feedback?.feedback ?? '')) blocked.add(item.tmdbId)
  }
  const scores = new Map(recommendations.map(item => [item.tmdbId, item.matchScore]))
  const waiting = new Map(queue.filter(item => item.status === 'want_to_watch').map(item => [item.tmdbId, item]))
  const eligible = [...waiting.values()].filter(item => !blocked.has(item.tmdbId) &&
    (!brief.limit || !item.runtime || item.runtime < brief.limit))
  const ids = new Set<number>()
  if (reference) {
    for (const movie of reference.related) if (!movie.adult) ids.add(movie.id)
  } else if (!brief.watchlist) {
    const genre = [...brief.tastes, ...preferences].map(key => tastes[key as keyof typeof tastes]).find(value => typeof value === 'number')
    const [catalog, favorite] = await Promise.all([
      (genre ? getMoviesByGenre(genre) : getTrendingMovies()).catch(() => null),
      !genre && rated[0]?.score >= 80 ? getMovieTasteFacts(rated[0].tmdbId).catch(() => null) : null,
    ])
    for (const item of recommendations.filter(item => !blocked.has(item.tmdbId)).slice(0, 5)) ids.add(item.tmdbId)
    for (const item of eligible.slice(0, 3)) ids.add(item.tmdbId)
    for (const movie of favorite?.related.slice(0, 5) ?? []) if (!movie.adult) ids.add(movie.id)
    for (const movie of catalog?.results ?? []) if (!movie.adult) ids.add(movie.id)
    for (const item of recommendations) ids.add(item.tmdbId)
  }

  const anchor = reference?.facts
  const anchorFacets = anchor && features(anchor)
  function rank(movie: MovieFacts) {
    const adjustment = preferenceScoreAdjustment({
      genre_ids: movie.genreIds, release_date: movie.releaseDate,
      original_language: movie.language, runtime: movie.runtime, popularity: movie.popularity,
    }, profile, { allowClassics: true })
    if (adjustment <= -1000) return null
    const facets = features(movie)
    const reasons: string[] = []
    let score = adjustment / 5 + (scores.get(movie.id) ?? 0) / 100
    const item = waiting.get(movie.id)
    if (item) {
      const days = Math.floor((Date.now() - item.addedAt.getTime()) / 86400000)
      score += Math.min(days / 365, 1)
      reasons.push(days ? days + 'd on your watchlist' : 'On your watchlist')
    }
    for (const key of preferences) {
      const value = evidence(movie, facets, key)
      const current = brief.tastes.includes(key)
      const negative = key.startsWith('-')
      const genre = typeof tastes[key.replace(/^-/, '') as keyof typeof tastes] === 'number'
      if (current && genre && negative && value) return null
      score += (negative ? -1 : 1) * value * (current ? 12 : 4)
      if (!negative && value >= 0.4) reasons.push((current ? 'Requested' : 'Saved') + ' · ' + key)
    }
    let strongest = 0
    let reason = ''
    for (const facet of FACET_IDS) {
      const match = facets[facet] * belief[facet].mean
      score += match * 3
      if (match > strongest && match > 0.06) {
        strongest = match
        reason = (belief[facet].explicitCount ? 'Taste Lab' : 'Ratings') + ' · ' + facet
      }
      if (anchorFacets) score += 2 * facets[facet] * anchorFacets[facet]
    }
    if (reason) reasons.push(reason)
    const liked = rated.find(film => film.score >= 80 && film.genreIds.some(id => movie.genreIds.includes(id)))
    if (liked) {
      score += 0.7
      reasons.push('Genre in common with ' + liked.title)
    }
    const detail = [movie.runtime && movie.runtime + ' min', movie.genreIds.map(genreName).filter(Boolean).slice(0, 2).join(' / '),
      ...reasons.slice(0, 3)].filter(Boolean).join(' · ')
    return { id: movie.id, title: movie.title, posterPath: movie.posterPath, year: Number(movie.releaseDate?.slice(0, 4)) || 0, detail, score }
  }

  if (anchor) blocked.add(anchor.id)
  // Rank the entire queue using cached metadata first. Enrich a bounded shortlist
  // with keywords and runtimes, retaining local matches if the catalog is down.
  const local = new Map<number, MovieFacts>()
  if (brief.watchlist) {
    for (const item of eligible) {
      const facts = {
        id: item.tmdbId, title: item.title, runtime: item.runtime, genreIds: item.genreIds,
        releaseDate: item.releaseDate, posterPath: item.posterPath, language: null,
        voteAverage: item.voteAverage ?? 0, voteCount: 0, popularity: 0,
      }
      local.set(item.tmdbId, facts)
    }
  }
  const candidates = brief.watchlist
    ? [...local.values()].map(film => ({ id: film.id, score: rank(film)?.score ?? -1000 }))
      .sort((a, b) => b.score - a.score).map(movie => movie.id)
    : [...ids].filter(id => !blocked.has(id)).slice(0, 18)
  const ranked = []
  // A cached watchlist title can still be useful when the catalog is unavailable.
  const enrich = candidates.slice(0, brief.watchlist ? 12 : 18)
  const details = await Promise.all(enrich.map(id => getMovieTasteFacts(id).catch(() => null)))
  for (const result of details) {
    if (result && enrich.includes(result.facts.id)) local.set(result.facts.id, result.facts)
  }
  for (const id of candidates) {
    const movie = local.get(id)
    if (!movie) continue
    if (brief.limit && (!movie.runtime || movie.runtime >= brief.limit)) continue
    const match = rank(movie)
    if (match) ranked.push(match)
  }
  const films = ranked.sort((a, b) => b.score - a.score).slice(0, discover ? 8 : brief.count ?? 3)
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
