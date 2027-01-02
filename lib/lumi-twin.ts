export type TwinFilm = { tmdbId: number; title: string; genreIds: number[]; runtime: number | null }
export type TwinData = {
  queue: TwinFilm[]
  ratings: { score: number; genreIds: number[] }[]
  preferences: number[]
}

export const modes = {
  Familiar: [],
  Light: [35, 10751, 16, 10749],
  Intense: [28, 27, 53, 80],
  Escape: [878, 14, 12],
} as const

export function simulate(data: TwinData, minutes: number, mode: keyof typeof modes) {
  const { ratings, queue, preferences } = data
  const average = ratings.reduce((sum, rating) => sum + rating.score, 0) / (ratings.length || 1)
  const signals = new Map<number, { total: number; count: number }>()
  for (const rating of ratings) {
    for (const genre of new Set(rating.genreIds)) {
      const signal = signals.get(genre) ?? { total: 0, count: 0 }
      signal.total += rating.score - average
      signal.count++
      signals.set(genre, signal)
    }
  }
  const mood: readonly number[] = modes[mode]
  const options = queue.flatMap(film => {
    if (!film.runtime || film.runtime < 1 || film.runtime > minutes) return []
    const genres = film.genreIds
    if (genres.some(id => preferences.includes(-id))) return []
    const match = genres.find(id => mood.includes(id))
    const saved = genres.find(id => preferences.includes(id))
    // Shrink sparse genre estimates toward this viewer's own average.
    const evidence = genres.map(id => {
      const signal = signals.get(id)
      return { id, count: signal?.count ?? 0, lift: signal ? signal.total / (signal.count + 4) : 0 }
    }).sort((a, b) => b.lift - a.lift)
    const affinity = evidence.reduce((sum, item) => sum + item.lift, 0) / Math.max(1, genres.length)
    const score = affinity + (saved ? 6 : 0) + (match ? 16 : 0)
    return [{ film, score, match, saved, strongest: evidence.find(item => item.lift > 0) }]
  })
  return options.sort((a, b) => b.score - a.score || a.film.tmdbId - b.film.tmdbId)
}
