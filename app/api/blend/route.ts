import { getBlendIndex } from '@/services/blend'
import { enforceRateLimit } from '@/lib/rate-limit'
import { getMovieById } from '@/services/tmdb'

export async function GET(request: Request) {
  const limited = await enforceRateLimit(request, { scope: 'film-blend', limit: 90, windowMs: 60000 })
  if (limited) return limited
  const params = new URL(request.url).searchParams
  const query = params.get('q')
  if (query !== null && query.length > 100) return Response.json({ error: 'Title too long.' }, { status: 400 })
  try {
    const index = await getBlendIndex()
    if (query !== null) return Response.json(index.search(query))
    const a = Number(params.get('a'))
    const b = Number(params.get('b'))
    const first = index.film(a)
    if (!first) return Response.json({ error: 'Choose a film in the Blend catalog.' }, { status: 404 })
    if (!params.has('b')) return Response.json(first)
    const weight = Number(params.get('weight') ?? 50)
    const limit = Number(params.get('minutes') ?? 0)
    if (!Number.isInteger(weight) || weight < 10 || weight > 90 || ![0, 90, 120, 150].includes(limit)) {
      return Response.json({ error: 'Invalid blend settings.' }, { status: 400 })
    }
    const skip = new Set(params.get("skip")?.split(",").slice(0, 40).map(Number))
    const mix = index.blend(a, b, weight, limit, params.get("solo") === "1", skip)
    if (!mix) return Response.json({ error: 'Choose two different films from the Blend catalog.' }, { status: 400 })
    const films = await Promise.all(mix.picks.slice(0, 8).map(async pick => {
      try {
        const movie = await getMovieById(pick.id)
        if (movie.adult || !movie.release_date || movie.release_date > new Date().toISOString().slice(0, 10)) return null
        if (movie.id === pick.id) pick.poster = movie.poster_path
        return pick
      } catch {
        return pick
      }
    }))
    return Response.json({ seeds: mix.seeds, picks: films.filter(Boolean) })
  } catch {
    return Response.json({ error: 'Film Blend is temporarily unavailable.' }, { status: 503 })
  }
}
