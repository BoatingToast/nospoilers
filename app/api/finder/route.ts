import { boundedJson } from '@/lib/bounded-json'
import { enforceRateLimit } from '@/lib/rate-limit'
import { identify } from '@/services/finder'
import { getMovieById } from '@/services/tmdb'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, { scope: 'film-finder', limit: 24, windowMs: 60000 })
  if (limited) return limited
  const body = await boundedJson(request, 4096).catch(() => null)
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  const year = body?.year ?? 0
  const exclude = body?.exclude ?? []
  if (text.length < 3 || text.length > 650 || !Number.isInteger(year) ||
      (year && (year < 1888 || year > new Date().getFullYear())) ||
      !Array.isArray(exclude) || exclude.length > 36 || !exclude.every(Number.isSafeInteger)) {
    return Response.json({ error: 'Check the description, year and skipped films.' }, { status: 400 })
  }
  try {
    const result = await identify(text, year, exclude)
    const matches = await Promise.all(result.matches.map(async film => {
      try {
        const movie = await getMovieById(film.id)
        if (movie.adult || movie.release_date > new Date().toISOString().slice(0,10)) return null
        if (movie.id === film.id) film.poster = movie.poster_path
      } catch {
        // Search also works with the local index alone.
      }
      return film
    }))
    return Response.json({ ...result, matches: matches.filter(Boolean), uncertain: result.uncertain || !matches[0] },
      { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    return Response.json({ error: 'Movie finder is temporarily unavailable.' }, { status: 503 })
  }
}
