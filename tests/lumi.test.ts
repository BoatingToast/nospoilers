import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Node strip-types needs an explicit file extension
import { refine, mergeTastes, validTaste, extractTastes, cleanBrief, fitsBrief, mixCandidates, radarLabel, freshMatches, researchKeys } from '../lib/lumi.ts'

// @ts-expect-error Node strip-types needs an explicit file extension
import { parseIntent, trustedIntent, isAccountRequest } from '../lib/lumi-agent.ts'

// @ts-expect-error Node strip-types expects a TypeScript file extension
import { publishTrends } from '../lib/lumi-research.ts'

test('a correction keeps the source, runtime and pacing but changes intensity', () => {
  const first = refine({ tastes: [] }, 'My watchlist under two hours, something fast and intense')
  const next = refine(first, 'These are all too serious. Something lighter')
  assert.equal(next.limit, 120)
  assert.equal(next.watchlist, true)
  assert.ok(next.tastes.includes('fast pacing'))
  assert.ok(next.tastes.includes('-intensity'))
  assert.ok(next.tastes.includes('humor'))
  assert.ok(!next.tastes.includes('intensity'))
  assert.deepEqual(refine(next, 'Start over'), { tastes: [] })
})

test('only explicit catalog labels can become memory', () => {
  assert.deepEqual(extractTastes('Tonight under 100 minutes from my watchlist'), [])
  assert.deepEqual(extractTastes('I love sci-fi but no horror'), ['sci-fi', '-horror'])
  assert.equal(validTaste('arbitrary text'), false)
  assert.equal(validTaste('constructor'), false)
  assert.equal(validTaste('-__proto__'), false)
  assert.deepEqual(mergeTastes(['comedy', 'horror'], ['-horror', 'comedy']), ['comedy', '-horror'])
})

test('runtime and source can change independently', () => {
  const brief = refine({ tastes: [] }, 'Double feature from my watchlist under 90 minutes')
  assert.deepEqual(refine(brief, 'Outside my watchlist'), { tastes: [], watchlist: false, count: 2, limit: 90 })
  assert.deepEqual(refine(brief, 'Any length'), { tastes: [], watchlist: true, count: 2 })
})

test('a multi-step request uses the watchlist as its source and one private list as its destination', () => {
  const goal = 'Find three movies under two hours from my watchlist and make a collection called Friday'
  assert.ok(isAccountRequest(goal))
  const task = parseIntent(goal, false, false)
  assert.ok(trustedIntent(task))
  assert.equal(task.source, 'watchlist')
  assert.equal(task.operation, 'create')
  assert.equal(task.collection, 'Friday')
  assert.equal(task.count, 3)
  assert.equal(task.index, 0)
  assert.equal(refine({ tastes: [] }, goal).limit, 120)
})

test('agent can act on one or several previous results without interpreting an ordinal as a score', () => {
  const one = parseIntent('Add #2 to my watchlist', false, true)
  assert.equal(one?.index, 2)
  assert.equal(one?.source, 'previous')
  assert.equal(one?.operation, 'queue')
  const many = parseIntent('Add the first two to a new collection called Favorites', false, true)
  assert.equal(many?.count, 2)
  assert.equal(many?.index, 0)
  assert.equal(many?.operation, 'create')
  assert.equal(many?.collection, 'Favorites')
  assert.equal(parseIntent('Rate this 8.5/10', true, false)?.value, 85)
  assert.equal(parseIntent('Mark this watched', true, false)?.operation, 'watched')
  assert.equal(parseIntent('Set my progress on this to 36%', true, false)?.source, 'current')
})

test('intent validation limits available account operations and scope', () => {
  const base = parseIntent('Show my ratings', false, false)
  assert.ok(trustedIntent(base))
  for (const override of [{ operation: 'delete_account' }, { count: 2000 }, { source: 'any' }, { value: 101 }, { index: -1 }]) {
    assert.equal(trustedIntent({ ...base, ...override }), false)
  }
  assert.equal(parseIntent('Do not add this to my watchlist', true, true), null)
  assert.equal(parseIntent('Show my notifications', false, false)?.operation, 'show')
  assert.equal(parseIntent('Mark my notifications read', false, false)?.operation, 'read')
  assert.equal(parseIntent('Rate this 15/10', true, false)?.value, 150)
  assert.equal(trustedIntent(parseIntent('Rate this 15/10', true, false)), false)
})


test('explicit genre exclusions, runtime and multiple acceptable genres survive both ranking passes', () => {
  const brief = refine({ tastes: [] }, 'comedy or sci-fi under two hours, no horror')
  assert.equal(fitsBrief(brief, [35, 27], 98), false)
  assert.equal(fitsBrief(brief, [878], null), false)
  assert.equal(fitsBrief(brief, [878], 120), false)
  assert.equal(fitsBrief(brief, [878], 119), true)
  assert.equal(fitsBrief(brief, [35], 95), true)
  assert.equal(fitsBrief(brief, [18], 95), false)
})

test('a full first pool cannot crowd out personal signals or reintroduce blocked titles', () => {
  assert.deepEqual(mixCandidates([[1, 2, 3, 4, 5], [2, 6], [7, 8]], new Set([1, 4]), 4), [2, 7, 6, 8])
  assert.deepEqual(mixCandidates([[], [2, 3, 4]], new Set([2]), 0), [])
})

test('saved searches contain only bounded constraints and never replay prior matches', () => {
  const brief = cleanBrief({ tastes: ['animation', 42, 'private note', 'animation'], query: 'secret', count: 900, limit: -3 })
  assert.deepEqual(brief.tastes, ['animation'])
  assert.equal(brief.limit, undefined)
  assert.equal(brief.count, undefined)
  assert.equal(radarLabel(brief).includes('secret'), false)
  const { fresh, seen } = freshMatches([7], [7, 9, 9, 4, 3, 5].map(id => ({ id })))
  assert.deepEqual(fresh.map(film => film.id), [9, 4, 3])
  assert.deepEqual(freshMatches(seen, fresh).fresh, [])
})

test('only controlled current-turn labels reach filmmaker research', () => {
  const ask = researchKeys('Cozy sci-fi under two hours, no horror. An original story with practical effects for date night. My email is private@example.test.')
  for (const key of ['want:sci-fi', 'short:sci-fi', 'avoid-horror', 'original', 'practical', 'date-night']) assert.ok(ask.includes(key), key)
  assert.ok(!ask.includes('want:horror'))
  assert.ok(!JSON.stringify(ask).includes('example.test'))
  assert.deepEqual(researchKeys('Rate Horror Story 90/100'), [])
  assert.deepEqual(researchKeys('Add Space Adventure to my watchlist'), [])
  assert.ok(!researchKeys('Under 90 minutes').some(key => key.startsWith('short:')))
})

test('aggregate publication withholds sparse signals, unknown labels and small complements', () => {
  const labels = { queue: 'Watchlist' }
  const trend = (members: number, total: number) => publishTrends([{ key: 'queue', members }], total, labels)
  assert.deepEqual(trend(19, 100), [])
  assert.deepEqual(trend(20, 39), [{ label: 'Watchlist', share: null, audience: 20 }])
  assert.deepEqual(trend(24, 51), [{ label: 'Watchlist', share: 45, audience: 20 }])
  assert.deepEqual(publishTrends([{ key: 'private label', members: 88 }], 120, labels), [])
})
