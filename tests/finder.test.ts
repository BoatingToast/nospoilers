import assert from 'node:assert/strict'
import test from 'node:test'
import type { MovieRow } from '../lib/finder'
// @ts-expect-error explicit TypeScript extension for node:test
import { SceneIndex, parseIndex, wordPieces } from '../lib/finder.ts'

const movies: MovieRow[] = [
  [1, 'The Station', 1980, 10000, 0, 1, [2, 17], [], []],
  [2, 'The Station', 2010, 10000, 1, 1, [2, 17], [], []],
  [3, 'Sea', 1990, 10000, 2, 1, [34], [], []],
]
const vectors = new Int8Array(3*384)
vectors[1] = vectors[385] = vectors[768] = 127
const index = new SceneIndex({
  terms: ['train', 'station', 'spoiler'],
  movies, sources: [[3, 'Sea', 125]],
}, vectors)

test('a scene can be retrieved by meaning alone without revealing the hidden clue', () => {
  const query = new Float32Array(384)
  query[0] = 1
  const result = index.search('mysterious submarine', query)
  assert.equal(result.matches[0].id, 3)
  assert.equal(result.matches[0].source, 'https://en.wikipedia.org/w/index.php?oldid=125')
  assert.equal(JSON.stringify(result).includes('spoiler'), false)
  assert.deepEqual(result.matches[0].clues, [])
})

test('remakes, skipped titles, fallbacks and insufficient matches', () => {
  const query = 'I remember a train in a station'
  assert.equal(index.search(query, null, 2010).matches[0].id, 2)
  assert.equal(index.search(query, null, 2010, [2]).matches[0].id, 1)
  assert.equal(index.search(query, null, 0, [1,2]).matches.length, 0)
  assert.equal(index.search('I think it was a movie', new Float32Array(384)).matches.length, 0)
  assert.equal(index.search(query, null).semantic, false)
  assert.equal(index.search('The Station', null, 1980).matches[0].year, 1980)
})

test('tokenizer normalizes accents, handles unknown words and bounds the model input', () => {
  const vocab = new Map([['cafe', 710], ['##s', 711], ['!', 720]])
  assert.deepEqual(wordPieces('Cafés! unknown', vocab), [101, 710, 711, 720, 100, 102])
  const long = wordPieces('cafe '.repeat(500), vocab)
  assert.equal(long.length, 128)
  assert.equal(long.at(-1), 102)
})

test('truncated scene payload is rejected', () => {
  const json = Buffer.from(JSON.stringify({ terms: [], movies, sources: [] }))
  const size = Buffer.alloc(4)
  size.writeUInt32LE(json.length)
  assert.throws(() => parseIndex(Buffer.concat([size, json])), /vectors/)
})
