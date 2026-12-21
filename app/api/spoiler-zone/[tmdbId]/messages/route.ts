import { boundedInteger } from '@/lib/request-limits'
import { NextResponse }                                        from 'next/server'
import { getServerSession }                                   from 'next-auth'
import { authOptions }                                        from '@/lib/auth'
import { prisma }                                             from '@/lib/db'
import { formatMessage, MSG_INCLUDE, VALID_SPOILER_LEVELS }   from '@/lib/spoiler-zone-helpers'
import { canViewSpoilerLevel, classifySpoilerBoundary }     from '@/lib/plot-passport'
import { enforceRateLimit }                                 from '@/lib/rate-limit'

type Params = { params: Promise<{ tmdbId: string }> }

// ── GET /api/spoiler-zone/[tmdbId]/messages ───────────────────────────────────
//
// Query params:
//   cursor  – ID of the oldest message already loaded (load-earlier pagination)
//   filter  – "newest" (default) | "top" | "top_today" | "top_week" | "top_month" | "theories"
//   q       – search query
//   limit   – max messages to return (default 50, max 100)
//
// Response: { messages, pinned, nextCursor, hasMore }

export async function GET(req: Request, { params }: Params) {
  const { tmdbId: tmdbRaw } = await params
  const tmdbId = parseInt(tmdbRaw, 10)
  if (isNaN(tmdbId)) return NextResponse.json({ error: 'Invalid tmdbId' }, { status: 400 })

  const session     = await getServerSession(authOptions)
  const currentUser = session?.user?.id ?? null
  const viewerPassport = currentUser
    ? await prisma.watchlistItem.findUnique({
        where: { userId_tmdbId: { userId: currentUser, tmdbId } },
        select: { progressPercent: true },
      })
    : null
  const viewerProgress = viewerPassport?.progressPercent ?? 0

  const url         = new URL(req.url)
  const cursor      = url.searchParams.get('cursor')
  const filter      = url.searchParams.get('filter') ?? 'newest'
  const q           = url.searchParams.get('q')?.trim()
  const level       = url.searchParams.get('level') ?? 'safe'  // spoiler level tab
  const limit       = boundedInteger(url.searchParams.get('limit'), 50, 100)

  // Base where clause: top-level messages only (no replies in main feed)
  const validLevel = VALID_SPOILER_LEVELS.includes(level as never) ? level : 'safe'
  const canSearchLevel = canViewSpoilerLevel(validLevel, viewerProgress)
  const baseWhere = {
    tmdbId,
    parentId:    null,
    isDeleted:   false,
    spoilerLevel: validLevel,
    ...(filter === 'theories' ? { isTheory: true } : {}),
    // Searching a locked level by candidate keywords would leak whether those
    // words occur even when the matching message body is redacted.
    ...(q && canSearchLevel ? { content: { contains: q, mode: 'insensitive' as const } } : {}),
  }

  // Keyset pagination follows the actual sort order and breaks ties by id.
  // For chronological modes, fetch newest first then display the page ascending.
  const isTopMode = filter.startsWith('top')
  const timeWindow = filter === 'top_today' ? 1 : filter === 'top_week' ? 7 : filter === 'top_month' ? 30 : null
  const since = timeWindow === null ? undefined : new Date(Date.now() - timeWindow * 86_400_000)
  if (filter === 'top_today') since?.setHours(0, 0, 0, 0)
  const orderBy = isTopMode
    ? [{ voteScore: 'desc' as const }, { createdAt: 'desc' as const }, { id: 'desc' as const }]
    : [{ createdAt: 'desc' as const }, { id: 'desc' as const }]
  const cursorRow = cursor ? await prisma.spoilerZoneMessage.findFirst({
    where: { id: cursor, tmdbId, parentId: null },
    select: { id: true, createdAt: true, voteScore: true },
  }) : null
  if (cursor && !cursorRow) return NextResponse.json({ error: 'Invalid message cursor' }, { status: 400 })
  const older = cursorRow ? [
    { createdAt: { lt: cursorRow.createdAt } },
    { createdAt: cursorRow.createdAt, id: { lt: cursorRow.id } },
  ] : []
  const cursorWhere = !cursorRow ? {} : isTopMode ? {
    OR: [
      { voteScore: { lt: cursorRow.voteScore } },
      { voteScore: cursorRow.voteScore, OR: older },
    ],
  } : { OR: older }
  const [pinnedRows, rows] = await Promise.all([
    prisma.spoilerZoneMessage.findMany({
      where: { tmdbId, isPinned: true, isDeleted: false },
      include: MSG_INCLUDE,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 10,
    }),
    prisma.spoilerZoneMessage.findMany({
      where: { ...baseWhere, isPinned: false, ...(since ? { createdAt: { gte: since } } : {}), ...cursorWhere },
      include: MSG_INCLUDE,
      orderBy,
      take: limit + 1,
    }),
  ])
  const hasMore = rows.length > limit
  const page = rows.slice(0, limit)
  const nextCursor = page.at(-1)?.id ?? null
  if (!isTopMode) page.reverse()
  return NextResponse.json({
    messages: page.map(message => formatMessage(message, currentUser, viewerProgress)),
    pinned: pinnedRows.map(message => formatMessage(message, currentUser, viewerProgress)),
    nextCursor, hasMore,
  }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
}

// ── POST /api/spoiler-zone/[tmdbId]/messages ──────────────────────────────────
// Body: { content, parentId?, isTheory?, movieTitle, spoilerLevel? }
// Requires active membership.

export async function POST(req: Request, { params }: Params) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const limited = await enforceRateLimit(req, {
    scope: 'spoiler-zone-post',
    identifier: `user:${session.user.id}`,
    limit: 30,
    windowMs: 60 * 1000,
  })
  if (limited) return limited

  const { tmdbId: tmdbRaw } = await params
  const tmdbId = parseInt(tmdbRaw, 10)
  if (isNaN(tmdbId)) return NextResponse.json({ error: 'Invalid tmdbId' }, { status: 400 })

  // Must be a member to post
  const membership = await prisma.spoilerZoneMembership.findUnique({
    where: { userId_tmdbId: { userId: session.user.id, tmdbId } },
  })
  if (!membership) return NextResponse.json({ error: 'Join the Spoiler Zone to post messages' }, { status: 403 })

  let body: { content?: string; parentId?: string; isTheory?: boolean; movieTitle?: string; spoilerLevel?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }

  const content      = body.content?.trim()
  const movieTitle   = body.movieTitle?.trim() ?? ''
  const requestedLevel = (VALID_SPOILER_LEVELS.includes(body.spoilerLevel as never)
    ? body.spoilerLevel : 'safe') as string

  if (!content || content.length === 0) return NextResponse.json({ error: 'Message cannot be empty' }, { status: 400 })
  if (content.length > 2000)            return NextResponse.json({ error: 'Message too long (max 2000 chars)' }, { status: 400 })

  const spoilerLevel = requestedLevel === 'theory' || requestedLevel === 'behind'
    ? requestedLevel
    : classifySpoilerBoundary(content, requestedLevel)

  if (body.parentId) {
    const parent = await prisma.spoilerZoneMessage.findUnique({ where: { id: body.parentId } })
    if (!parent || parent.tmdbId !== tmdbId) return NextResponse.json({ error: 'Parent message not found' }, { status: 400 })
  }

  const created = await prisma.spoilerZoneMessage.create({
    data: {
      tmdbId,
      movieTitle,
      userId:      session.user.id,
      content,
      parentId:    body.parentId ?? null,
      isTheory:    body.isTheory ?? false,
      spoilerLevel,
    },
    include: MSG_INCLUDE,
  })

  return NextResponse.json({ message: formatMessage(created, session.user.id) }, { status: 201 })
}
