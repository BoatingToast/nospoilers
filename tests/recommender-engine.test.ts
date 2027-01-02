import assert from 'node:assert/strict'
import test from 'node:test'
import type { MovieFacts, TasteEvidence } from '../lib/recommender/engine'
// @ts-expect-error explicit TypeScript extension is intentional for node:test
import { buildTasteModel, diversify, matchPercent, ratingWeights, scoreMovie } from '../lib/recommender/engine.ts'

function movie(id: number, extra: Partial<MovieFacts> = {}): MovieFacts {
  return {
    id, title: `Film ${id}`, posterPath: '/p.jpg', releaseDate: '2010-01-01', genreIds: [18],
    voteAverage: 7, voteCount: 3000, popularity: 20, language: 'en', runtime: 110, ...extra,
  }
}

const loved = (id: number, extra: Partial<MovieFacts> = {}): TasteEvidence =>
  ({ movie: movie(id, extra), kind: 'rating', weight: 1, rating: 95 })
const disliked = (id: number, extra: Partial<MovieFacts> = {}): TasteEvidence =>
  ({ movie: movie(id, extra), kind: 'rating', weight: -1, rating: 15 })

test('a film connected to a loved film beats an unconnected one', () => {
  const model = buildTasteModel([loved(1, { recommendedIds: [10] })])
  const connected = scoreMovie(model, movie(10))
  assert.ok(connected.value > scoreMovie(model, movie(11)).value)
  assert.equal(connected.because[0].id, 1)
})

test('more loved films leading to the same place is stronger evidence', () => {
  const one = buildTasteModel([loved(1, { recommendedIds: [10] }), loved(2, { recommendedIds: [99] })])
  const two = buildTasteModel([loved(1, { recommendedIds: [10] }), loved(2, { recommendedIds: [10] })])
  assert.ok(scoreMovie(two, movie(10)).parts.connections > scoreMovie(one, movie(10)).parts.connections)
})

test('lookalikes of disliked films are pushed down and never cited as a reason', () => {
  const liked = loved(1, { recommendedIds: [10] })
  const lookalike = scoreMovie(buildTasteModel([liked, disliked(2, { recommendedIds: [10] })]), movie(10))
  const unrelated = scoreMovie(buildTasteModel([liked, disliked(2, { recommendedIds: [77] })]), movie(10))
  assert.ok(lookalike.value < unrelated.value)
  assert.ok(lookalike.because.every(item => item.id !== 2))
})

test('ratings are read on the personal scale of each member', () => {
  const [top, , bottom] = ratingWeights([76, 60, 41])
  assert.ok(top > 0)
  assert.ok(bottom < 0)
})

test('match stays between 1 and 99 and rises with the score', () => {
  const values = [-20, -1, 0, 1, 2, 20].map(value => matchPercent(value))
  assert.ok(values.every(value => value >= 1 && value <= 99))
  assert.deepEqual(values, [...values].sort((a, b) => a - b))
})

test('an empty history still ranks well-regarded films first', () => {
  const model = buildTasteModel([])
  assert.ok(scoreMovie(model, movie(1, { voteAverage: 8.4 })).value > scoreMovie(model, movie(2, { voteAverage: 5.1 })).value)
})

test('diversity keeps the best film first and loses nothing', () => {
  const model = buildTasteModel([loved(1, { recommendedIds: [10, 11, 12] })])
  const ranked = [10, 11, 12].map(id => {
    const film = movie(id, id === 12 ? { genreIds: [35] } : {})
    return { movie: film, score: scoreMovie(model, film) }
  }).sort((a, b) => b.score.value - a.score.value)
  const result = diversify(ranked, 3)
  assert.equal(result[0].movie.id, ranked[0].movie.id)
  assert.equal(new Set(result.map((item: { movie: MovieFacts }) => item.movie.id)).size, 3)
})

test('positive and negative pick feedback change the ordering of unseen neighbors', () => {
  const byId = [movie(20, { genreIds: [878] }), movie(21, { genreIds: [35] })]
  const model = buildTasteModel([
    { movie: movie(2, { genreIds: [878], recommendedIds: [20] }), kind: 'liked-pick', weight: 0.8 },
    { movie: movie(3, { genreIds: [35], recommendedIds: [21] }), kind: 'disliked-pick', weight: -0.6 },
  ])
  const [positive, negative] = byId.map(film => scoreMovie(model, film))
  assert.ok(positive.value > negative.value)
  assert.equal(positive.because[0]?.id, 2)
  assert.ok(!negative.because.some(item => item.id === 3))
})

test('a lone dislike ranks its genre below an unseen genre at equal quality', () => {
  const model = buildTasteModel([disliked(1, { genreIds: [27] })])
  const horror = scoreMovie(model, movie(2, { genreIds: [27] }))
  const comedy = scoreMovie(model, movie(3, { genreIds: [35] }))
  assert.ok(horror.value < comedy.value)
})

test('a narrow rating range retains absolute preferences as history grows', () => {
  assert.ok(ratingWeights(Array(100).fill(90)).every(weight => weight > 0.5))
  assert.ok(ratingWeights(Array(100).fill(25)).every(weight => weight < -0.5))
  assert.equal(ratingWeights([60])[0], 0)
})

test('a strong first rating favors a related film over an equally rated unrelated one', () => {
  const [weight] = ratingWeights([92])
  const model = buildTasteModel([{ ...loved(1, { genreIds: [878] }), weight }])
  assert.ok(scoreMovie(model, movie(2, { genreIds: [878] })).value >
    scoreMovie(model, movie(3, { genreIds: [35] })).value)
})
