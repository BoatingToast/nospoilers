import assert from 'node:assert/strict'
import test from 'node:test'
import type { GroupCandidate, GroupFilters, GroupMemberFit } from '../lib/movie-night-ranking'
// @ts-expect-error explicit TypeScript extension is intentional for node:test
import { buildBallot, describeGroupPick, explainGroupPick, groupFit, rankForGroup } from '../lib/movie-night-ranking.ts'

const neutral = { crowd: 0.5, tense: 0.5, chill: 0.5, deep: 0.5, wildcard: 0.5 }
const filters: GroupFilters = { mood: 'crowd', maxRuntime: null, vetoGenres: [], unseenOnly: true, avoidDivisive: false }

function film(tmdbId: number, matches: Record<string, number | Partial<GroupMemberFit>>, extra: Partial<GroupCandidate> = {}): GroupCandidate {
  return {
    tmdbId, genreIds: [18], runtime: 110, moods: neutral,
    members: Object.entries(matches).map(([userId, value]) => ({
      userId, match: 60, seen: false, wants: false, blocked: false,
      ...(typeof value === 'number' ? { match: value } : value),
    })),
    ...extra,
  }
}

const order = (films: GroupCandidate[], change: Partial<GroupFilters> = {}, ids = ['a', 'b']): number[] =>
  rankForGroup(films, ids, { ...filters, ...change }).map((pick: { candidate: GroupCandidate }) => pick.candidate.tmdbId)

test('a film everyone likes beats one that splits the group', () => {
  assert.deepEqual(order([film(1, { a: 95, b: 30 }), film(2, { a: 66, b: 64 })]), [2, 1])
  assert.ok(groupFit([66, 64]) > groupFit([95, 30]))
})

test('only the selected people count', () => {
  const films = [film(1, { a: 95, b: 30 }), film(2, { a: 66, b: 64 })]
  assert.deepEqual(order(films, {}, ['a']), [1, 2])
  assert.deepEqual(order(films, {}, []), [])
})

test("one person's boundary rules a film out for the whole group", () => {
  const films = [film(1, { a: 90, b: { match: 90, blocked: true } }), film(2, { a: 50, b: 50 })]
  assert.deepEqual(order(films), [2])
  assert.deepEqual(order(films, {}, ['a']), [1, 2])
})

test('limits exclude seen, long, vetoed and unknown-length films', () => {
  const films = [
    film(1, { a: { seen: true }, b: 60 }),
    film(2, { a: 60, b: 60 }, { runtime: 170 }),
    film(3, { a: 60, b: 60 }, { runtime: null }),
    film(4, { a: 60, b: 60 }, { genreIds: [27] }),
    film(5, { a: 60, b: 60 }),
  ]
  assert.deepEqual(order(films, { maxRuntime: 120, vetoGenres: [27] }), [5])
  assert.ok(order(films, { unseenOnly: false }).includes(1))
})

test('mood outweighs a modest difference in fit', () => {
  const grim = film(1, { a: 70, b: 70 }, { moods: { ...neutral, chill: 0 } })
  const gentle = film(2, { a: 60, b: 60 }, { moods: { ...neutral, chill: 1 } })
  assert.deepEqual(order([grim, gentle]), [1, 2])
  assert.deepEqual(order([grim, gentle], { mood: 'chill' }), [2, 1])
})

test('the ballot makes room for the person the top films ignore', () => {
  const films = [1, 2, 3, 4].map(id => film(id, { a: 90, b: 52 })).concat(film(5, { a: 52, b: 80 }))
  const ranked = rankForGroup(films, ['a', 'b'], filters)
  assert.equal(ranked[4].candidate.tmdbId, 5)
  const ballot = buildBallot(ranked, 3).map((pick: { candidate: GroupCandidate }) => pick.candidate.tmdbId)
  assert.ok(ballot.includes(5))
  assert.equal(new Set(ballot).size, 3)
})

test('notes read naturally, and live-room notes name nobody', () => {
  const [pick] = rankForGroup([film(1, { a: 80, b: 40, c: 75 })], ['a', 'b', 'c'], filters)
  const nameOf = (id: string) => ({ a: 'You', b: 'Sam', c: 'Kim' })[id] ?? '?'
  assert.equal(explainGroupPick(pick, nameOf), 'Strongest for Kim and you. Sam is the one compromising.')
  assert.doesNotMatch(describeGroupPick(pick), /You|Sam|Kim/)
})
