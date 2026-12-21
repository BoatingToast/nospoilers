import { NextResponse }     from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions }      from '@/lib/auth'
import { prisma }           from '@/lib/db'

type Params = { params: Promise<{ tmdbId: string; messageId: string }> }

// ── POST /api/spoiler-zone/[tmdbId]/messages/[messageId]/vote ──────────────
// Body: { type: "upvote" | "downvote" }
// Toggling the same vote removes it. Switching vote reverses.
// Returns: { voteScore: number; userVote: "upvote" | "downvote" | null }

export async function POST(req: Request, { params }: Params) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { messageId, tmdbId: rawTmdbId } = await params
  const tmdbId = Number(rawTmdbId)
  if (!Number.isInteger(tmdbId) || tmdbId <= 0 || tmdbId > 2147483647) return NextResponse.json({ error: 'Invalid movie' }, { status: 400 })

  let body: { type?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }

  const voteType = body?.type
  if (voteType !== 'upvote' && voteType !== 'downvote') {
    return NextResponse.json({ error: 'type must be "upvote" or "downvote"' }, { status: 400 })
  }

  const userId = session.user.id
  const result = await prisma.$transaction(async tx => {
    const [message] = await tx.$queryRaw<Array<{ userId: string; isDeleted: boolean }>>`
      SELECT "userId", "isDeleted" FROM "SpoilerZoneMessage"
      WHERE id = ${messageId} AND "tmdbId" = ${tmdbId} FOR NO KEY UPDATE
    `
    if (!message || message.isDeleted) return { error: 'Message not found', status: 404 } as const
    if (message.userId === userId) return { error: 'Cannot vote own message', status: 400 } as const

    const existing = await tx.spoilerZoneVote.findUnique({
      where: { messageId_userId: { messageId, userId } },
    })
    const newVote = existing?.type === voteType ? null : voteType
    const previousValue = existing?.type === 'upvote' ? 1 : existing?.type === 'downvote' ? -1 : 0
    const nextValue = newVote === 'upvote' ? 1 : newVote === 'downvote' ? -1 : 0
    if (newVote) {
      await tx.spoilerZoneVote.upsert({
        where: { messageId_userId: { messageId, userId } },
        create: { messageId, userId, type: newVote }, update: { type: newVote },
      })
    } else {
      await tx.spoilerZoneVote.deleteMany({ where: { messageId, userId } })
    }
    const updated = await tx.spoilerZoneMessage.update({
      where: { id: messageId },
      data: { voteScore: { increment: nextValue - previousValue } },
      select: { voteScore: true },
    })
    return { voteScore: updated.voteScore, userVote: newVote }
  })
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json(result)
}
