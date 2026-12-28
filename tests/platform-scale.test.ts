import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Explicit extensions are needed by Node's TypeScript runner.
import { sharedReport } from '../lib/shared-report.ts'
// @ts-expect-error Explicit extensions are needed by Node's TypeScript runner.
import { parseRange } from '../lib/admin-range.ts'
// @ts-expect-error Explicit extensions are needed by Node's TypeScript runner.
import { boundedJson } from '../lib/bounded-json.ts'

test('aggregate reads share one in-flight operation per UTC window, including retries', async () => {
  let calls = 0
  const report = sharedReport(async () => {
    calls++
    if (calls === 1) throw new Error('temporary')
    return calls
  })
  const range = parseRange('7d', Date.UTC(2026, 11, 20))
  await assert.rejects(report(range), /temporary/)
  const batch = Array.from({ length: 50 }, () => report(range))
  assert.equal(new Set(batch).size, 1)
  assert.equal(await batch[0], 2)
  assert.equal(await report(range), 2)
  assert.equal(await report(parseRange('30d', Date.UTC(2026, 11, 20))), 3)
  assert.equal(await report(parseRange('7d', Date.UTC(2026, 11, 21))), 4)
})

test('JSON limits count bytes even across split Unicode characters without a size header', async () => {
  const bytes = new TextEncoder().encode('{"name":"한"}')
  const request = () => new Request('https://example.test', {
    method: 'POST',
    body: new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    }),
    duplex: 'half',
  } as RequestInit)
  assert.deepEqual(await boundedJson(request(), bytes.length), { name: '한' })
  await assert.rejects(boundedJson(request(), bytes.length - 1), RangeError)
})
