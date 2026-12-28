import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Explicit extension for node:test.
import { parseCaptions, reachedCaptions } from '../lib/caption-track.ts'

test('a recap includes only finished cues, including after seeking backward', () => {
  const cues = parseCaptions('WEBVTT\r\n\r\n1\r\n00:00.000 --> 00:03.100\r\n<i>First</i>\r\n\r\n00:00:04.000 --> 00:00:05.000\r\nLater')
  assert.deepEqual(reachedCaptions(cues, 3.1), [{ start: 0, end: 3.1, text: 'First' }])
  assert.equal(reachedCaptions(cues, 5).length, 2)
  assert.equal(reachedCaptions(cues, 3).length, 0)
})

test('malformed tracks and excessive duration fail before publication', () => {
  for (const input of ['WEBVTT', 'anything', 'WEBVTT\n\n00:03.000 --> 00:01.000\nX',
    'WEBVTT\n\n00:00.000 --> 05:00:00.000\nX', 'WEBVTT\n\n00:00.000 --> 00:03.000\n<i></i>']) {
    assert.throws(() => parseCaptions(input))
  }
})
