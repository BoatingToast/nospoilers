import type { RecommendationItem, TMDbMovie } from '@/types'

type Film = { id: number; title: string; year: number; posterPath?: string | null; detail?: string }
export type Reply = { content: string; films?: Film[] }

const shelf = [
  { id: 120467, title: 'The Grand Budapest Hotel', year: 2014, detail: '100 min · Dry wit and candy-colored design', mood: /comedy|funny|laugh|light/ },
  { id: 129, title: 'Spirited Away', year: 2001, detail: '125 min · Dreamy, hand-drawn fantasy', mood: /fantasy|anime|dream/ },
  { id: 107, title: 'Snatch', year: 2000, detail: '103 min · Fast cuts and dark humor', mood: /crime|dark comedy/ },
  { id: 8392, title: 'My Neighbor Totoro', year: 1988, detail: '86 min · Gentle, sunlit animation', mood: /cozy|family|kids|gentle|short|relax/ },
  { id: 76, title: 'Before Sunrise', year: 1995, detail: '101 min · Intimate, conversational romance', mood: /date|romanc|love/ },
  { id: 329865, title: 'Arrival', year: 2016, detail: '116 min · Atmospheric, cerebral sci-fi', mood: /sci.?fi|space|thoughtful/ },
  { id: 76341, title: 'Mad Max: Fury Road', year: 2015, detail: '121 min · Kinetic action and practical stunts', mood: /action|energy|fast|intense/ },
  { id: 419430, title: 'Get Out', year: 2017, detail: '104 min · Tense, sharply satirical horror', mood: /scary|horror|thrill|suspense/ },
  { id: 244786, title: 'Whiplash', year: 2014, detail: '107 min · Percussive editing and intense drama', mood: /drama|music/ },
  { id: 105, title: 'Back to the Future', year: 1985, detail: '116 min · Playful, brisk adventure', mood: /fun|adventure|classic/ },
]

async function read(url: string, signal: AbortSignal, body?: object) {
  const response = await fetch(url, {
    signal,
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (!response.ok) throw new Error('Unavailable')
  return response.json()
}

export async function similarMovies(id: number, title: string, seen: number[], signal: AbortSignal): Promise<Reply> {
  const data: { results: TMDbMovie[] } = await read('/api/movies/' + id + '/similar', signal)
  const films = data.results.filter(film => !film.adult && film.id !== id && !seen.includes(film.id)).slice(0, 3)
  return {
    content: films.length ? 'If you liked ' + title + ', try these.' : 'I’m out of matches for that one. Try another title.',
    films: films.map(film => ({
      id: film.id, title: film.title, year: Number(film.release_date?.slice(0, 4)),
    })),
  }
}

export async function pick(prompt: string, seen: number[], signal: AbortSignal): Promise<Reply> {
  const clue = prompt.match(/^(?:find (?:a |the )?(?:movie|film)|what(?:'s| is) (?:that|the) (?:movie|film))\s*[:,-]?\s*(.*)/i)
  if (clue) {
    if ((clue[1]?.length ?? 0) < 3) return { content: 'Try “Find a movie: ” followed by a scene you remember.' }
    const { matches } = await read('/api/finder', signal, { text: clue[1].slice(0, 650) })
    return { content: matches.length ? 'Do any of these look familiar?' : 'Try another detail, like a location or a prop.', films: matches.slice(0, 3) }
  }

  const similar = prompt.match(/(?:\blike|similar to)\s+(.+?)[?.!]*$/i)
  if (similar) {
    const { results }: { results: TMDbMovie[] } = await read('/api/movies/search?q=' + encodeURIComponent(similar[1]), signal)
    const movie = results.find(film => !film.adult)
    if (!movie) return { content: 'I couldn’t match that title. Try “More like” followed by the movie name.' }
    return similarMovies(movie.id, movie.title, seen, signal)
  }

  if (/my (taste|ratings|picks|recommendations)/i.test(prompt)) {
    const { items } = await read('/api/recommendations?limit=20', signal)
    const match = items.find((item: RecommendationItem) => !item.feedback && !seen.includes(item.tmdbId))
    if (!match) return { content: 'I’m out of personal picks. Rate a few more movies or tell me a mood.' }
    return {
      content: 'Based on your NoSpoilers ratings, I’d go with this one.',
      films: [{ id: match.tmdbId, title: match.title, year: Number(match.releaseDate?.slice(0, 4)), detail: match.matchScore + '% match' }],
    }
  }

  const minutes = prompt.match(/(?:under|within|less than|max)\s*(\d+)\s*(h|hour|min|m)/i)
  const limit = minutes ? Number(minutes[1]) * (minutes[2].toLowerCase() === 'h' ? 60 : 1) : Infinity
  const options = shelf.filter(film => parseInt(film.detail) < limit && !seen.includes(film.id))
  const mood = prompt.toLowerCase()
  const matches = options.filter(film => film.mood.test(mood))
  if (!matches.length && shelf.some(film => film.mood.test(mood))) {
    return { content: 'I’m out of picks for that mood and runtime. Try another mood or ask for “More like” a favorite title.' }
  }
  const count = /double|two movies/i.test(prompt) ? 2 : 1
  const films = [...matches, ...options.filter(film => !matches.includes(film))].slice(0, count)
  if (films.length < count) return { content: 'I’m out of picks in that range. Try a longer runtime or start a new chat.' }
  return {
    content: count === 2 ? 'Start with the first pick, then switch gears for the second.' : matches.length ? 'I’d go with ' + films[0].title + '.' : 'Here’s a pick from my shortlist. You can also ask for “More like” a favorite movie.',
    films: films.map(({ id, title, year, detail }) => ({ id, title, year, detail })),
  }
}
