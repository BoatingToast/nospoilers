import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Node strip-types needs an explicit file extension
import { simulate } from '../lib/lumi-twin.ts'

const library = {
  queue: [
    { tmdbId: 1, title: 'Comedy', genreIds: [35], runtime: 95 },
    { tmdbId: 2, title: 'Action', genreIds: [28], runtime: 85 },
    { tmdbId: 3, title: 'Unknown', genreIds: [28], runtime: null },
  ],
  ratings: [{ score: 85, genreIds: [35] }, { score: 55, genreIds: [28] }],
  preferences: [] as number[],
}

test('Taste Twin compares a mood with the viewer’s baseline without changing it', () => {
  const baseline = simulate(library, 95, 'Familiar')
  assert.equal(baseline[0].film.title, 'Comedy')
  assert.equal(simulate(library, 95, 'Intense')[0].film.title, 'Action')
  assert.deepEqual(simulate(library, 95, 'Familiar'), baseline)
})

test('time and saved exclusions take priority over genre signals', () => {
  assert.deepEqual(simulate(library, 84, 'Intense'), [])
  assert.deepEqual(simulate({ ...library, preferences: [-28] }, 90, 'Intense'), [])
})
