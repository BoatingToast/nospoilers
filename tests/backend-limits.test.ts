import assert from 'node:assert/strict'
import test from 'node:test'
import JSZip from 'jszip'
// @ts-expect-error explicit TypeScript extension is intentional for node:test
import { boundedInteger } from '../lib/request-limits.ts'
// @ts-expect-error explicit TypeScript extension is intentional for node:test
import { parseTasteImport } from '../services/imports/parser.ts'

test('query parameter limits reject malformed integers and cap expensive requests', () => {
  assert.equal(boundedInteger(null, 25, 100), 25)
  assert.equal(boundedInteger('NaN', 25, 100), 25)
  assert.equal(boundedInteger('-8', 25, 100), 25)
  assert.equal(boundedInteger('12abc', 25, 100), 25)
  assert.equal(boundedInteger('0', 25, 100), 1)
  assert.equal(boundedInteger('1000000000000000000000', 25, 100), 100)
  assert.equal(boundedInteger('12', 25, 100), 12)
})

test('ZIP imports can stream CSV entries from JSZip without async iterator support', async () => {
  const zip = new JSZip()
  zip.file('ratings.csv', 'Name,Year,Rating\nThe Matrix,1999,5\n')
  const bytes = await zip.generateAsync({ type: 'nodebuffer' })
  const result = await parseTasteImport(bytes, 'ratings.zip')
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].title, 'The Matrix')
  assert.equal(result.items[0].ratingScore, 100)
})
