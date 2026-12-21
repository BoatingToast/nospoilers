import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error explicit TypeScript extension is intentional for node:test
import { createBoundedAsyncCache } from '../lib/bounded-async-cache.ts'

test('coalesces concurrent catalog requests and refreshes only after expiration', async () => {
  let time = 0
  let calls = 0
  const cache = createBoundedAsyncCache<number>(3, 100, () => time)
  const load = async () => ++calls
  assert.deepEqual(await Promise.all([cache.get('movie:1', load), cache.get('movie:1', load)]), [1, 1])
  time = 99
  assert.equal(await cache.get('movie:1', load), 1)
  time = 100
  assert.equal(await cache.get('movie:1', load), 2)
})

test('failed catalog work stays retryable and completed entries are evicted by recent use', async () => {
  const cache = createBoundedAsyncCache<number>(2, 100)
  await assert.rejects(cache.get('a', async () => { throw new Error('unavailable') }))
  assert.equal(await cache.get('a', async () => 1), 1)
  await cache.get('b', async () => 2)
  await cache.get('a', async () => 3)
  await cache.get('c', async () => 4)
  assert.equal(await cache.get('b', async () => 5), 5)
})

test('pending work is protected from eviction and admits no additional work at capacity', async () => {
  const cache = createBoundedAsyncCache<number>(1, 100)
  let finish: (value: number) => void = () => {}
  const original = cache.get('active', () => new Promise(resolve => { finish = resolve }))
  await assert.rejects(cache.get('another', async () => 2), /capacity/)
  const duplicate = cache.get('active', async () => 3)
  finish(1)
  assert.deepEqual(await Promise.all([original, duplicate]), [1, 1])
})
