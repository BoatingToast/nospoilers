import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cleanSearchQuery, describeClient, isBot, movieIdFromPath, parseUsageEvent, parseVisitId, referrerHost, routeTemplate,
// @ts-expect-error Node's type-stripping test runner requires the .ts suffix.
} from '../lib/usage-events.ts'
// @ts-expect-error Node's type-stripping test runner requires the .ts suffix.
import { fillDays, parseRange, percentChange } from '../lib/admin-range.ts'

test('paths collapse to routes without usernames or invite codes', () => {
  assert.equal(routeTemplate('/profile/ethan?tab=1'), '/profile/[username]')
  assert.equal(routeTemplate('/movie-night/ABC123'), '/movie-night/[code]')
  assert.equal(routeTemplate('/collections/new'), '/collections/new')
  assert.equal(routeTemplate('/collections/abc'), '/collections/[id]')
  assert.equal(routeTemplate('/theater/preview'), '/theater/preview')
  assert.equal(routeTemplate('/What Is This@x'), '/other')
  assert.equal(movieIdFromPath('/movie/603'), 603)
  assert.equal(movieIdFromPath('/movie/abc'), null)
})

test('events keep only whitelisted properties', () => {
  const event = parseUsageEvent({
    name: 'title_click', path: '/discover', tmdbId: 603, value: 'x',
    properties: { surface: '/profile/someone', position: 4, email: 'a@b.co' },
  })
  assert.deepEqual(event, {
    name: 'title_click', route: '/discover', tmdbId: 603, value: null,
    properties: { surface: '/profile/[username]', position: 4 },
  })
  assert.equal(parseUsageEvent({ name: 'invented', path: '/' }), null)
  assert.equal(parseUsageEvent({ name: 'page_view', path: '/admin/members' }), null)
  assert.equal(parseUsageEvent({ name: 'page_leave', path: '/', value: 9e9 })?.value, 3600)
})

test('searches that look like contact details are dropped', () => {
  assert.equal(cleanSearchQuery('  The   Matrix '), 'the matrix')
  for (const query of ['me@example.com', 'https://x.co', '555 123 4567', 'a']) assert.equal(cleanSearchQuery(query), null)
  assert.equal(parseUsageEvent({ name: 'search', path: '/', properties: { query: 'me@example.com' } }), null)
})

test('client details are coarse and bots are ignored', () => {
  assert.deepEqual(describeClient('Mozilla/5.0 (iPhone) AppleWebKit Version/19 Mobile Safari/604'), { device: 'mobile', browser: 'Safari' })
  assert.equal(isBot('Googlebot/2.1'), true)
  assert.equal(isBot(''), true)
  assert.equal(referrerHost('https://www.reddit.com/r/movies?u=1', 'www.nospoilers.xyz'), 'reddit.com')
  assert.equal(referrerHost('https://nospoilers.xyz/a', 'www.nospoilers.xyz'), null)
  assert.equal(parseVisitId('nope'), null)
})

test('ranges cover whole UTC days and fill gaps with zero', () => {
  const range = parseRange('7d', Date.UTC(2026, 11, 26, 15))
  assert.equal(range.since.toISOString(), '2026-12-20T00:00:00.000Z')
  assert.equal(range.previousSince.toISOString(), '2026-12-13T00:00:00.000Z')
  assert.equal(parseRange('bogus').days, 30)
  const days = fillDays([{ day: '2026-12-21', value: 3 }], range.since, 7)
  assert.equal(days.length, 7)
  assert.deepEqual(days.map(day => day.value), [0, 3, 0, 0, 0, 0, 0])
  assert.equal(percentChange(5, 0), null)
  assert.equal(percentChange(15, 10), 50)
})
