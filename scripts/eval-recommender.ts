/**
 * Replays real viewing histories through the production scoring engine.
 *
 *   node --experimental-strip-types scripts/eval-recommender.ts \
 *     --people people.ndjson --catalog catalog.ndjson [--engine old/engine.ts] [--group test]
 *
 * `people` comes from ml/film_graph/benchmark.py. `catalog` is a TMDb snapshot,
 * one film per line. Neither may be committed. Films are ranked against every
 * candidate the engine would collect, never against a hand-picked sample.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import type { MovieFacts, TasteEvidence } from '../lib/recommender/engine'
// @ts-expect-error explicit TypeScript extension is intentional for direct Node execution
import { FilmGraph } from '../lib/recommender/film-graph.ts'

const { values: options } = parseArgs({ options: {
  people: { type: 'string' }, catalog: { type: 'string' }, out: { type: 'string' },
  engine: { type: 'string', default: 'lib/recommender/engine.ts' },
  group: { type: 'string', default: 'dev' }, known: { type: 'string', default: '5,20,50' },
  limit: { type: 'string', default: '400' }, 'no-graph': { type: 'boolean', default: false },
  /** Try other weights without editing the engine, e.g. '{"familiarity":0}'. */
  weights: { type: 'string', default: '{}' },
} })
if (!options.people || !options.catalog) throw new Error('Pass --people and --catalog.')

const engine: typeof import('../lib/recommender/engine') = await import(pathToFileURL(path.resolve(options.engine)).href)
Object.assign(engine.WEIGHTS ?? {}, JSON.parse(options.weights))
const folder = path.join(import.meta.dirname, '..', 'data', 'film-graph')
const graph = options['no-graph'] ? FilmGraph.empty : FilmGraph.parse(
  JSON.parse(readFileSync(path.join(folder, 'manifest.json'), 'utf8')), gunzipSync(readFileSync(path.join(folder, 'graph.bin.gz'))))

const lines = (file: string) => readFileSync(file, 'utf8').split('\n').filter(Boolean)
const films = new Map<number, MovieFacts>()
for (const line of lines(options.catalog)) {
  const film = JSON.parse(line)
  films.set(film.id, {
    id: film.id, title: film.title, posterPath: film.poster, releaseDate: film.date, genreIds: film.g,
    voteAverage: film.va, voteCount: film.vc, popularity: film.pop, language: film.lang, runtime: film.runtime,
    keywords: film.kw, directors: film.dir ?? [], cast: film.cast, recommendedIds: film.recs,
    graphLinks: graph.links(film.id),
  })
}
const [header, ...people] = lines(options.people).map(line => JSON.parse(line))
const fame = new Map<number, number>(header.fame)
/** Finding a little-known favourite is worth more than finding a famous one. */
const rarity = (id: number) => 1 / Math.sqrt((fame.get(id) ?? 0) + 50)

const TOP = 10
const discount = (rank: number) => 1 / Math.log2(rank + 2)
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
const results: Array<Record<string, unknown>> = []
const calibration: Array<[number, 0 | 1]> = []
const group = people.filter(person => person.group === options.group).slice(0, Number(options.limit))

for (const known of options.known.split(',').map(Number)) {
  const rows: Array<Record<string, number>> = []
  const shown = new Set<number>()
  for (const { ratings } of group as Array<{ ratings: Array<[number, number]> }>) {
    const inCatalog = ratings.filter(([id]) => films.has(id))
    const [seen, hidden] = [inCatalog.slice(0, known), inCatalog.slice(known)]
    const mean = average(ratings.map(([, score]) => score))
    const loved = new Set(hidden.filter(([, score]) => score >= 80 && score > mean).map(([id]) => id))
    const disliked = new Set(hidden.filter(([, score]) => score <= 50 || score < mean - 15).map(([id]) => id))
    if (loved.size < 5) continue

    const weights = engine.ratingWeights(seen.map(([, score]) => score))
    const evidence: TasteEvidence[] = seen.map(([id, rating], index) =>
      ({ movie: films.get(id)!, kind: 'rating', weight: weights[index], rating }))
    const watched = new Set(seen.map(([id]) => id))
    const pool = new Set<number>()
    // The same anchors the live service follows.
    const anchors = evidence.filter(item => item.weight > 0.2).sort((a, b) => b.weight - a.weight).slice(0, 24)
    for (const { movie } of anchors) for (const id of movie.recommendedIds ?? []) pool.add(id)
    // Films only the graph found are capped, because each costs a live request.
    const linked = new Map<number, number>()
    for (const { movie, weight } of evidence) {
      for (const link of movie.graphLinks ?? []) {
        if (!watched.has(link.id)) linked.set(link.id, (linked.get(link.id) ?? 0) + link.strength * weight)
      }
    }
    const picks = [...linked].filter(([, total]) => total > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0])
    for (const [id] of picks.slice(0, Math.ceil(anchors.length * 1.5))) pool.add(id)
    const model = engine.buildTasteModel(evidence)
    const score = (id: number) => engine.scoreMovie(model, films.get(id)!)
    const top = [...pool]
      .filter(id => !watched.has(id) && films.has(id) && films.get(id)!.voteCount >= 80 && films.get(id)!.posterPath)
      .map(id => ({ id, value: score(id).value }))
      .sort((a, b) => b.value - a.value || a.id - b.id)
      .slice(0, TOP)
      .map(item => item.id)
    for (const [id] of hidden.slice(0, 40)) {
      // Lukewarm films count as not liked, or the percentages would look inflated.
      calibration.push([score(id).value, loved.has(id) ? 1 : 0])
    }

    const gain = (value: (id: number) => number) => {
      const best = [...loved].map(value).sort((a, b) => b - a).slice(0, TOP)
      return top.reduce((sum, id, rank) => sum + (loved.has(id) ? value(id) * discount(rank) : 0), 0)
        / best.reduce((sum, item, rank) => sum + item * discount(rank), 0)
    }
    const hits = top.filter(id => loved.has(id)).length
    const misses = top.filter(id => disliked.has(id)).length
    top.forEach(id => shown.add(id))
    rows.push({ accuracy: gain(() => 1), discovery: gain(rarity), hit: hits > 0 ? 1 : 0, liked: hits + misses ? hits / (hits + misses) : NaN, pool: pool.size })
  }
  const column = (name: string) => rows.map(row => row[name]).filter(Number.isFinite)
  results.push({
    known, people: rows.length,
    ...Object.fromEntries(['accuracy', 'discovery', 'hit', 'liked', 'pool'].map(name => [name, Number(average(column(name)).toFixed(4))])),
    films: shown.size, perPerson: { accuracy: column('accuracy'), discovery: column('discovery') },
  })
}

console.table(results.map(({ perPerson: _, ...row }) => row))
const bins = Array.from({ length: 8 }, () => ({ predicted: 0, liked: 0, count: 0 }))
for (const [value, label] of calibration) {
  const match = engine.matchPercent(value)
  const bin = bins[Math.min(7, Math.floor(match / 12.5))]
  bin.predicted += match; bin.liked += label * 100; bin.count++
}
console.table(bins.filter(bin => bin.count > 50).map(bin => ({
  match: Math.round(bin.predicted / bin.count), liked: Math.round(bin.liked / bin.count), films: bin.count })))
if (options.out) writeFileSync(options.out, JSON.stringify({ results, calibration }))
