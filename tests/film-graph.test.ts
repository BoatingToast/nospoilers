import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import type { FilmLink } from '../lib/recommender/film-graph'
// @ts-expect-error explicit TypeScript extension is intentional for node:test
import { buildTasteModel, scoreMovie } from '../lib/recommender/engine.ts'
// @ts-expect-error explicit TypeScript extension is intentional for node:test
import { FilmGraph, LINK_CLICKS } from '../lib/recommender/film-graph.ts'
// @ts-expect-error explicit TypeScript extension is intentional for node:test
import { labelOutcome } from '../lib/recommender/learner.ts'

const folder = path.join(import.meta.dirname, '..', 'data', 'film-graph')
const manifest = JSON.parse(readFileSync(path.join(folder, 'manifest.json'), 'utf8'))
const payload = gunzipSync(readFileSync(path.join(folder, 'graph.bin.gz')))
const graph = FilmGraph.parse(manifest, payload)

const film = (id: number, extra = {}) => ({
  id, title: `Film ${id}`, posterPath: '/p.jpg', releaseDate: '2010-01-01', genreIds: [18],
  voteAverage: 7, voteCount: 3000, popularity: 20, language: 'en', runtime: 110, ...extra,
})

test('the shipped graph matches its signed manifest and open licences', () => {
  assert.equal(createHash('sha256').update(payload).digest('hex'), manifest.sha256)
  assert.equal(graph.size, manifest.films)
  assert.ok(Object.values(manifest.sources).every(licence => licence === 'CC0-1.0'))
})

test('every link is usable, ordered, and never points back at the film itself', () => {
  for (const id of [949, 78, 238, 129, 496243]) {
    const links: FilmLink[] = graph.links(id)
    assert.ok(links.length >= 10, `film ${id} has ${links.length} links`)
    assert.ok(links.every((link, index) => link.id !== id && graph.has(link.id)
      && link.strength > 0 && link.support > 0 && (index === 0 || link.strength <= links[index - 1].strength)))
  }
})

test('known companions are linked: Heat leads to Thief', () => {
  assert.ok(graph.links(949).some((link: FilmLink) => link.id === 11524))
})

test('unknown films and an unavailable graph give no links instead of failing', () => {
  assert.deepEqual(graph.links(999_999_999), [])
  assert.deepEqual(FilmGraph.empty.links(949), [])
})

test('a damaged file is refused', () => {
  assert.throws(() => FilmGraph.parse(manifest, payload.subarray(0, payload.length - 8)), /size/)
  assert.throws(() => FilmGraph.parse({ ...manifest, format: 2 }, payload), /format/)
})

test('the graph raises a film on its own signal and can explain it', () => {
  const evidence = (support: number) => [{
    movie: film(1, { graphLinks: [{ id: 10, strength: 0.9, support }] }), kind: 'rating' as const, weight: 1, rating: 95,
  }]
  const linked = scoreMovie(buildTasteModel(evidence(LINK_CLICKS)), film(10))
  assert.ok(linked.parts.readers > 0 && linked.parts.connections === 0)
  assert.equal(linked.because[0].readTogether, true)
  assert.equal(scoreMovie(buildTasteModel(evidence(4)), film(10)).because[0].readTogether, false)
})

test('the parts add up to the value, so each can be corrected on its own', () => {
  const model = buildTasteModel([{ movie: film(1, { recommendedIds: [10] }), kind: 'rating', weight: 1, rating: 95 }])
  const score = scoreMovie(model, film(10))
  const total = (Object.values(score.parts) as number[]).reduce((sum, part) => sum + part, 0)
  assert.ok(Math.abs(total - score.value) < 1e-9)
})

test('outcomes become labels that reflect how much each action says', () => {
  const none = { opened: false, saved: false, feedback: null, rating: null }
  assert.deepEqual(labelOutcome({ ...none, saved: true }), { label: 1, weight: 1 })
  assert.deepEqual(labelOutcome({ ...none, feedback: 'not_interested' }), { label: 0, weight: 1 })
  assert.equal(labelOutcome({ ...none, feedback: 'watched' }), null)
  assert.ok(labelOutcome(none)!.weight < labelOutcome({ ...none, opened: true })!.weight)
  // What they thought after watching outranks having saved it.
  assert.equal(labelOutcome({ ...none, saved: true, rating: 20 })!.label, 0)
})
