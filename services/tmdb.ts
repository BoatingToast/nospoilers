import type {
  TMDbMovie,
  TMDbMovieDetail,
  TMDbCredits,
  TMDbSearchResponse,
  TMDbMultiSearchResponse,
  TMDbWatchProvidersResponse,
  TMDbPersonDetail,
  TMDbPersonMovieCredits,
  TMDbVideosResponse,
} from '@/types'
import type {
  MovieWatchAccessType,
  MovieWatchAvailability,
  MovieWatchProvider,
} from '@/lib/movie-uploads'
import { selectAutomaticMovieMatch } from '@/lib/movie-matching'
import { createBoundedAsyncCache } from '@/lib/bounded-async-cache'
import type { MovieFacts } from '@/lib/recommender/engine'

// The override keeps browser tests hermetic by pointing them at a local TMDb
// fixture server. Production continues to use TMDb unless explicitly configured.
const BASE_URL = process.env.TMDB_BASE_URL ?? 'https://api.themoviedb.org/3'

const PLACEHOLDER_TOKEN  = 'your-tmdb-read-access-token'
const PLACEHOLDER_APIKEY = 'your-tmdb-api-key'

function getRealToken(): string | null {
  const t = process.env.TMDB_ACCESS_TOKEN
  return t && t !== PLACEHOLDER_TOKEN ? t : null
}

function getRealApiKey(): string | null {
  const k = process.env.TMDB_API_KEY
  return k && k !== PLACEHOLDER_APIKEY ? k : null
}

function getHeaders(): HeadersInit {
  const token = getRealToken()
  if (token) return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  return { 'Content-Type': 'application/json' }
}

function buildUrl(path: string, params: Record<string, string> = {}): string {
  const url    = new URL(`${BASE_URL}${path}`)
  const token  = getRealToken()
  const apiKey = getRealApiKey()

  // Only append api_key when using key-based auth (no Bearer token)
  if (!token && apiKey) url.searchParams.set('api_key', apiKey)

  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  url.searchParams.sort()
  return url.toString()
}

function assertCredentials() {
  if (!getRealToken() && !getRealApiKey()) {
    throw new Error(
      'TMDb credentials missing. Add TMDB_ACCESS_TOKEN or TMDB_API_KEY to your .env file. ' +
      'Get a free key at https://www.themoviedb.org/settings/api'
    )
  }
}

const MAX_CONCURRENT = 12
const MAX_QUEUED = 120
const QUEUE_TIMEOUT_MS = 5_000
const REQUEST_TIMEOUT_MS = 8_000
let activeRequests = 0
const queue: Array<() => void> = []
const inFlight = new Map<string, Promise<unknown>>()

async function withRequestSlot<T>(work: () => Promise<T>): Promise<T> {
  if (activeRequests >= MAX_CONCURRENT) {
    if (queue.length >= MAX_QUEUED) throw new Error('TMDb request capacity exceeded')
    await new Promise<void>((resolve, reject) => {
      const resume = () => { clearTimeout(timer); resolve() }
      const timer = setTimeout(() => {
        const index = queue.indexOf(resume)
        if (index >= 0) queue.splice(index, 1)
        reject(new Error('TMDb request queue timed out'))
      }, QUEUE_TIMEOUT_MS)
      queue.push(resume)
    })
  } else {
    activeRequests++
  }
  try {
    return await work()
  } finally {
    const next = queue.shift()
    if (next) next()
    else activeRequests--
  }
}

async function requestTmdb<T>(url: string, path: string, revalidate: number): Promise<T> {
  const res = await fetch(url, {
    headers: getHeaders(),
    next: { revalidate },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined)
    // Avoid including upstream response bodies or credential-bearing URLs in logs.
    throw new Error(`TMDb ${res.status} on ${path}`)
  }
  return res.json() as Promise<T>
}

async function tmdbFetch<T>(
  path: string,
  params: Record<string, string> = {},
  revalidate = 3600,
): Promise<T> {
  assertCredentials()
  const url = buildUrl(path, params)
  const key = `${revalidate}:${url}`
  const existing = inFlight.get(key)
  if (existing) return existing as Promise<T>

  // The Next data cache handles completed responses; this map coalesces only
  // overlapping requests within an instance and is cleared on every outcome.
  const request = withRequestSlot(() => requestTmdb<T>(url, path, revalidate))
  inFlight.set(key, request)
  try {
    return await request
  } finally {
    inFlight.delete(key)
  }
}

// Reuse public candidate data across all recommendation surfaces in a warm
// instance. Next's fetch data cache still supplies the cross-instance cache.
const recommendationCatalog = createBoundedAsyncCache<TMDbSearchResponse>(256, 5 * 60_000)
const movieTasteFacts = createBoundedAsyncCache<MovieTasteFacts>(1_500, 6 * 60 * 60_000)

function cachedRecommendationList(path: string, params: Record<string, string> = {}) {
  const key = `${path}:${JSON.stringify(params)}`
  return recommendationCatalog.get(key, () => tmdbFetch<TMDbSearchResponse>(path, params))
}

type DetailWithTasteFacts = Omit<TMDbMovieDetail, 'genre_ids'> & {
  keywords?: { keywords?: { name: string }[] }
  credits?: Partial<TMDbCredits>
  recommendations?: { results?: { id: number }[] }
  similar?: { results?: { id: number }[] }
}

export interface MovieTasteFacts {
  facts: MovieFacts
  /** Listings for the films this one leads to, so they can be scored too. */
  related: TMDbMovie[]
}

/** Everything the taste engine needs about one film, in a single request. */
export function getMovieTasteFacts(id: number): Promise<MovieTasteFacts> {
  return movieTasteFacts.get(String(id), async () => {
    const movie = await tmdbFetch<DetailWithTasteFacts>(
      `/movie/${id}`,
      { append_to_response: 'keywords,credits,recommendations,similar' },
      86_400,
    )
    const recommendations = (movie.recommendations?.results ?? []) as TMDbMovie[]
    const similar = (movie.similar?.results ?? []) as TMDbMovie[]
    return {
      facts: {
        id: movie.id,
        title: movie.title,
        posterPath: movie.poster_path,
        releaseDate: movie.release_date || null,
        genreIds: (movie.genres ?? []).map(genre => genre.id),
        voteAverage: movie.vote_average ?? 0,
        voteCount: movie.vote_count ?? 0,
        popularity: movie.popularity ?? 0,
        language: movie.original_language ?? null,
        runtime: movie.runtime && movie.runtime > 0 ? movie.runtime : null,
        keywords: (movie.keywords?.keywords ?? []).map(keyword => keyword.name.toLowerCase()),
        directors: (movie.credits?.crew ?? []).filter(person => person.job === 'Director').map(person => person.name),
        cast: (movie.credits?.cast ?? []).slice(0, 8).map(person => person.name),
        recommendedIds: recommendations.map(item => item.id),
        similarIds: similar.map(item => item.id),
      },
      related: [...recommendations, ...similar],
    }
  })
}

// ─── Search ──────────────────────────────────────────────────────────────────

export async function searchMovies(query: string, page = 1): Promise<TMDbSearchResponse> {
  return tmdbFetch('/search/movie', { query, page: String(page), include_adult: 'false' })
}

export async function findAutomaticMovieMatch(title: string, releaseYear: number | null) {
  const search = await searchMovies(title)
  return selectAutomaticMovieMatch(title, releaseYear, search.results)
}

export async function findMovieByImdbId(imdbId: string): Promise<TMDbMovie | null> {
  const data = await tmdbFetch<{ movie_results?: TMDbMovie[] }>(
    `/find/${encodeURIComponent(imdbId)}`,
    { external_source: 'imdb_id' },
    86400,
  )
  return data.movie_results?.[0] ?? null
}

export async function searchMulti(query: string): Promise<TMDbMultiSearchResponse> {
  return tmdbFetch('/search/multi', { query, include_adult: 'false' }, 60)
}

// ─── People ──────────────────────────────────────────────────────────────────

export async function getPersonById(id: number): Promise<TMDbPersonDetail> {
  return tmdbFetch(`/person/${id}`, {}, 86400)
}

export async function getPersonMovieCredits(id: number): Promise<TMDbPersonMovieCredits> {
  return tmdbFetch(`/person/${id}/movie_credits`, {}, 86400)
}

// ─── Movie detail ─────────────────────────────────────────────────────────────

export async function getMovieById(id: number): Promise<TMDbMovieDetail> {
  return tmdbFetch(`/movie/${id}`)
}

export async function getMovieCredits(id: number): Promise<TMDbCredits> {
  return tmdbFetch(`/movie/${id}/credits`)
}

export async function getMovieVideos(id: number): Promise<TMDbVideosResponse> {
  return tmdbFetch(`/movie/${id}/videos`, {}, 21600)
}

export async function getMovieSimilar(id: number): Promise<TMDbSearchResponse> {
  return cachedRecommendationList(`/movie/${id}/similar`)
}

export async function getMovieKeywords(id: number): Promise<string[]> {
  try {
    const data = await tmdbFetch<{ keywords: { id: number; name: string }[] }>(
      `/movie/${id}/keywords`,
      {},
      86400, // cache for 24 h — keywords rarely change
    )
    return (data.keywords ?? []).map(k => k.name.toLowerCase())
  } catch {
    return []
  }
}

/** Detail and keywords in one request, for scoring a candidate's taste facets. */
export async function getMovieWithKeywords(
  id: number,
): Promise<{ movie: TMDbMovieDetail; keywords: string[] }> {
  const movie = await tmdbFetch<TMDbMovieDetail & { keywords?: { keywords?: { name: string }[] } }>(
    `/movie/${id}`,
    { append_to_response: 'keywords' },
    86400,
  )
  return {
    movie,
    keywords: (movie.keywords?.keywords ?? []).map(keyword => keyword.name.toLowerCase()),
  }
}

export async function getMovieRecommendations(id: number): Promise<TMDbSearchResponse> {
  return cachedRecommendationList(`/movie/${id}/recommendations`)
}

export async function getMovieWatchProviders(
  id: number,
  region = 'US',
): Promise<MovieWatchAvailability | null> {
  const data = await tmdbFetch<TMDbWatchProvidersResponse>(
    `/movie/${id}/watch/providers`,
    {},
    21600,
  )
  const regionCode = region.toUpperCase()
  const availability = data.results?.[regionCode]
  if (!availability) return null

  const providerMap = new Map<number, MovieWatchProvider & { displayPriority: number }>()
  const groups: Array<[
    keyof Pick<typeof availability, 'flatrate' | 'free' | 'ads' | 'rent' | 'buy'>,
    MovieWatchAccessType,
  ]> = [
    ['flatrate', 'stream'],
    ['free', 'free'],
    ['ads', 'ads'],
    ['rent', 'rent'],
    ['buy', 'buy'],
  ]

  for (const [key, accessType] of groups) {
    for (const provider of availability[key] ?? []) {
      const existing = providerMap.get(provider.provider_id)
      if (existing) {
        if (!existing.accessTypes?.includes(accessType)) existing.accessTypes?.push(accessType)
        continue
      }

      providerMap.set(provider.provider_id, {
        name: provider.provider_name,
        url: availability.link,
        source: 'tmdb',
        providerId: provider.provider_id,
        logoPath: provider.logo_path,
        accessTypes: [accessType],
        displayPriority: provider.display_priority,
      })
    }
  }

  const providers = [...providerMap.values()]
    .sort((a, b) => a.displayPriority - b.displayPriority)
    .map(provider => ({
      name: provider.name, url: provider.url, source: provider.source, providerId: provider.providerId,
      logoPath: provider.logoPath, accessTypes: provider.accessTypes,
    }))

  return { region: regionCode, link: availability.link, providers }
}

// ─── Discovery ───────────────────────────────────────────────────────────────

export async function getTrendingMovies(timeWindow: 'day' | 'week' = 'week'): Promise<TMDbSearchResponse> {
  return tmdbFetch(`/trending/movie/${timeWindow}`)
}

export async function getPopularMovies(page = 1): Promise<TMDbSearchResponse> {
  return tmdbFetch('/movie/popular', { page: String(page) })
}

export async function getTopRatedMovies(page = 1): Promise<TMDbSearchResponse> {
  return cachedRecommendationList('/discover/movie', {
    sort_by: 'vote_average.desc',
    page: String(page),
    include_adult: 'false',
    include_video: 'false',
    'vote_average.gte': '7.2',
    'vote_count.gte': '2000',
  })
}

export async function getNowPlaying(): Promise<TMDbSearchResponse> {
  return tmdbFetch('/movie/now_playing')
}

export async function getMoviesByGenre(
  genreId: number,
  page = 1
): Promise<TMDbSearchResponse> {
  return cachedRecommendationList('/discover/movie', {
    with_genres:  String(genreId),
    sort_by:      'popularity.desc',
    page:         String(page),
    include_adult: 'false',
    'vote_count.gte': '100',
  })
}

/** A caller-built /discover/movie query. The caller owns adult and date filters. */
export async function discoverMovies(
  params: Record<string, string>,
  revalidate = 86_400,
): Promise<TMDbSearchResponse> {
  return tmdbFetch('/discover/movie', { ...params }, revalidate)
}

export async function getHiddenGems(): Promise<TMDbSearchResponse> {
  const today = new Date().toISOString().slice(0, 10)

  return tmdbFetch('/discover/movie', {
    sort_by:              'vote_average.desc',
    'vote_average.gte':   '7.0',
    'vote_count.gte':     '100',
    'vote_count.lte':     '2000',
    'popularity.gte':     '2',
    'popularity.lte':     '35',
    'primary_release_date.lte': today,
    include_adult:        'false',
    include_video:        'false',
  })
}

// ─── Catalog collection ──────────────────────────────────────────────────────

export type CatalogMedia = 'movie' | 'tv'
export interface CatalogListItem {
  id: number
  title?: string
  name?: string
  adult?: boolean
  poster_path?: string | null
  release_date?: string
  first_air_date?: string
  original_language?: string
  popularity?: number
  vote_average?: number
  vote_count?: number
}

export async function getCatalogList(path: string, page = 1): Promise<CatalogListItem[]> {
  const data = await tmdbFetch<{ results?: CatalogListItem[] }>(path, { page: String(page) }, 3600)
  return data.results ?? []
}

type Named = { name: string }
export interface CatalogDetail extends CatalogListItem {
  genres?: Named[]
  production_countries?: Array<{ iso_3166_1: string }>
  origin_country?: string[]
  production_companies?: Named[]
  networks?: Named[]
  created_by?: Named[]
  credits?: { cast?: Named[]; crew?: Array<Named & { job: string }> }
  keywords?: { keywords?: Named[]; results?: Named[] }
  'watch/providers'?: { results?: Record<string, { flatrate?: Array<{ provider_name: string }> }> }
  runtime?: number | null
  number_of_seasons?: number
  number_of_episodes?: number
  budget?: number
  revenue?: number
  status?: string
}

export async function getCatalogDetail(media: CatalogMedia, id: number): Promise<CatalogDetail> {
  return tmdbFetch(`/${media}/${id}`, { append_to_response: 'credits,keywords,watch/providers' }, 3600)
}

export type { TMDbMovie, TMDbMovieDetail, TMDbCredits, TMDbSearchResponse }
