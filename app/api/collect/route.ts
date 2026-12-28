import type { Prisma } from '@prisma/client'
import { readSessionToken } from '@/lib/session-cookie'
import { boundedJson } from '@/lib/bounded-json'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { enforceRateLimit } from '@/lib/rate-limit'
import {
  describeClient, isBot, MAX_EVENTS_PER_REQUEST, MAX_USAGE_BODY_BYTES,
  parseUsageEvent, parseVisitId, referrerHost,
} from '@/lib/usage-events'

export const runtime = 'nodejs'

const done = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
const invalid = (status = 400) => Response.json({ error: 'Invalid usage events.' }, { status })

/** Stores whitelisted usage events. IP addresses and user agents are not stored. */
export async function POST(request: NextRequest) {
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return invalid(403)
  // Browser privacy signals are honored here as well as in the client.
  if (request.headers.get('sec-gpc') === '1' || request.headers.get('dnt') === '1') return done()
  const userAgent = request.headers.get('user-agent') ?? ''
  if (isBot(userAgent)) return done()

  const limited = await enforceRateLimit(request, { scope: 'usage-collect', limit: 120, windowMs: 60_000 })
  if (limited) return limited
  if (Number(request.headers.get('content-length') ?? 0) > MAX_USAGE_BODY_BYTES) return invalid(413)

  let body: { visitId?: unknown; referrer?: unknown; events?: unknown }
  try {
    body = await boundedJson(request, MAX_USAGE_BODY_BYTES)
  } catch (error) {
    return invalid(error instanceof RangeError ? 413 : 400)
  }
  const visitId = parseVisitId(body?.visitId)
  if (!visitId || !Array.isArray(body.events) || body.events.length > MAX_EVENTS_PER_REQUEST) return invalid()
  const events = body.events.map(parseUsageEvent).filter(event => event !== null)
  if (!events.length) return done()

  try {
    const token = await readSessionToken({ req: request })
    let userId: string | null = null
    if (token?.id) {
      const user = await prisma.user.findUnique({
        where: { id: token.id as string },
        select: { id: true, sessionVersion: true, usageOptOut: { select: { userId: true } } },
      })
      if (!user || user.sessionVersion !== (token.sessionVersion ?? 0) || user.usageOptOut) return done()
      userId = user?.id ?? null
    }
    const region = request.headers.get('x-vercel-ip-country')?.toUpperCase() ?? ''
    const country = /^[A-Z]{2}$/.test(region) ? region : null
    const referrer = referrerHost(body.referrer, request.headers.get('host'))
    const client = describeClient(userAgent)
    await prisma.usageEvent.createMany({
      data: events.map(event => ({
        ...event, properties: event.properties as Prisma.InputJsonObject,
        visitId, userId, country, ...client,
        referrer: event.name === 'page_view' ? referrer : null,
      })),
    })
  } catch (error) {
    // Analytics must never surface as a product failure.
    console.error('[collect]', error instanceof Error ? error.name : 'Unknown error')
  }
  return done()
}
