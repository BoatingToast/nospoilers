import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Node strip-types needs an explicit file extension
import { refine, mergeTastes, validTaste, extractTastes } from '../lib/lumi.ts'

// @ts-expect-error Node strip-types needs an explicit file extension
import { parseIntent, trustedIntent, isAccountRequest } from '../lib/lumi-agent.ts'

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
