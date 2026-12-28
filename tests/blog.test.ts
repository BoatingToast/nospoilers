import test from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error Explicit extension for node:test.
import { formatKeys, newStory, readStory, section, card, validPostId } from '../lib/blog.ts'

test('each template makes independent, editable drafts and requires a complete first edition', () => {
  for (const key of formatKeys) {
    const draft = newStory(key)
    const other = newStory(key)
    assert.deepEqual(readStory(draft, false), draft)
    assert.throws(() => readStory(draft, true))
    draft.title = ' Late show '
    draft.intro = 'A quiet film.'
    for (const row of draft.sections) row.body = 'One idea.'
    assert.equal(readStory(draft, true).title, 'Late show')
    assert.equal(other.sections[0].body, '')
    draft.sections[0].body = '    '
    assert.throws(() => readStory(draft, true))
  }
})

test('public card data excludes hidden titles, text and linked films', () => {
  const story = { ...newStory('essay'), title: 'A title', intro: 'A line.',
    sections: [{ ...section('Hidden reveal', 'Secret'), spoiler: true, film: { id: 12, title: 'Secret movie' } }],
  }
  const preview = card(readStory(story, true))
  assert.equal(preview.spoilers, true)
  assert.doesNotMatch(JSON.stringify(preview), /Secret|Hidden reveal/)
  assert.equal(preview.minutes, 1)
})

test('reject forged paths, oversized content and unrecognized formats', () => {
  const draft = newStory('essay')
  for (const patch of [
    { cover: '../private' }, { format: 'constructor' }, { format: '__proto__' },
    { intro: 'x'.repeat(281) }, { title: 'x'.repeat(121) },
    { sections: Array(21).fill(section()) }, { sections: [] },
    { sections: [{ ...section(), film: { id: 'javascript:alert(1)', title: 'bad' } }] },
    { sections: [{ ...section(), spoiler: 'false' }] }, { sections: [section('', 'a'.repeat(8001))] },
  ]) assert.throws(() => readStory({ ...draft, ...patch }, false))
  assert.equal(validPostId('write'), false)
  assert.equal(validPostId(crypto.randomUUID()), true)
})
