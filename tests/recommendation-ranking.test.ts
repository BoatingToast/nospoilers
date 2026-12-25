import assert from 'node:assert/strict'
import test from 'node:test'
// Node 22 runs this erasable TypeScript test directly.
// @ts-expect-error explicit TypeScript extension is intentional for node:test
import { buildGenreAffinities, scoreGenreAffinity } from '../services/recommendation-ranking.ts'

test('genre affinities use actual rating metadata and penalize repeated dislikes', () => {
  const affinities = buildGenreAffinities([
    { score: 95, genreIds: [18, 9648] },
    { score: 91, genreIds: [18] },
    { score: 22, genreIds: [28] },
    { score: 30, genreIds: [28, 878] },
  ])

  assert.ok(scoreGenreAffinity([18], affinities).points > 0)
  assert.ok(scoreGenreAffinity([28], affinities).points < 0)
  assert.equal(scoreGenreAffinity([35], affinities).points, 0)
})
