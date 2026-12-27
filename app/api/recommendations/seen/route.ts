import { NextRequest, NextResponse } from 'next/server'
import { getToken } from '@/lib/get-auth-token'
import { enforceRateLimit } from '@/lib/rate-limit'
import { markExposures } from '@/services/recommendation-learning'

const MAX_IDS = 60
const MAX_BODY = 8_192

function ids(value: unknown): string[] | null {
  if (value === undefined) return []
  return Array.isArray(value) && value.length <= MAX_IDS && value.every(id => typeof id === 'string' && /^[a-z0-9]{20,40}$/.test(id))
    ? value : null
}

/** Records which recommendations were on screen and which were opened. */
export async function POST(request: NextRequest) {
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return NextResponse.json({ error: 'Invalid request.' }, { status: 403 })
  const token = await getToken({ req: request })
  if (!token?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const userId = token.id as string
  const limited = await enforceRateLimit(request, {
    scope: 'recommendation-seen', identifier: `user:${userId}`, limit: 60, windowMs: 60_000,
  })
  if (limited) return limited

  const text = await request.text()
  let body: { seen?: unknown; opened?: unknown } | null = null
  try { body = text.length <= MAX_BODY ? JSON.parse(text) : null } catch { /* handled below */ }
  const seen = ids(body?.seen)
  const opened = ids(body?.opened)
  if (!body || !seen || !opened) return NextResponse.json({ error: 'Invalid exposures.' }, { status: 400 })

  try {
    if (seen.length + opened.length > 0) await markExposures(userId, seen, opened)
  } catch (error) {
    // A missed observation must never look like a product failure.
    console.error('[recommendations/seen]', error instanceof Error ? error.name : 'Unknown error')
  }
  return new Response(null, { status: 204 })
}
