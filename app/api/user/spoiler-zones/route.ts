/**
 * GET /api/user/spoiler-zones
 *
 * Returns the current user's Spoiler Zone memberships enriched with:
 *   - memberCount, messageCount, unreadCount, lastActivity
 *   - pinned, notificationsEnabled, isActive
 *
 * Used by the dashboard hub section, profile page, and profile memberships component.
 */

import { NextResponse }     from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions }      from '@/lib/auth'
import { prisma }           from '@/lib/db'
import type { SZMembership } from '@/types'

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const userId = session.user.id

  const memberships = await prisma.spoilerZoneMembership.findMany({
    where:   { userId },
    orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
  })

  if (memberships.length === 0) return NextResponse.json([])

  const tmdbIds          = memberships.map(m => m.tmdbId)
  const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000)

  const [memberCounts, messageStats] = await Promise.all([
    prisma.spoilerZoneMembership.groupBy({
      by: ['tmdbId'], where: { tmdbId: { in: tmdbIds } }, _count: { id: true },
    }),
    // The join uses each membership's own last-seen timestamp without one SQL
    // request per movie. Counts and latest activity share the same scan.
    prisma.$queryRaw<Array<{ tmdbId: number; total: bigint; unread: bigint; latest: Date | null }>>`
      SELECT membership."tmdbId", COUNT(message.id) AS total,
        COUNT(message.id) FILTER (WHERE message."createdAt" > membership."lastSeenAt") AS unread,
        MAX(message."createdAt") AS latest
      FROM "SpoilerZoneMembership" membership
      LEFT JOIN "SpoilerZoneMessage" message ON message."tmdbId" = membership."tmdbId" AND NOT message."isDeleted"
      WHERE membership."userId" = ${userId}
      GROUP BY membership."tmdbId"
    `,
  ])
  const memberMap = new Map(memberCounts.map(row => [row.tmdbId, row._count.id]))
  const statsMap = new Map(messageStats.map(row => [row.tmdbId, row]))

  const result: SZMembership[] = memberships.map(m => ({
    id:                   m.id,
    tmdbId:               m.tmdbId,
    movieTitle:           m.movieTitle,
    moviePoster:          m.moviePoster,
    memberCount:          memberMap.get(m.tmdbId)  ?? 0,
    messageCount:         Number(statsMap.get(m.tmdbId)?.total ?? 0),
    unreadCount:          Number(statsMap.get(m.tmdbId)?.unread ?? 0),
    lastActivity:         statsMap.get(m.tmdbId)?.latest?.toISOString() ?? null,
    joinedAt:             m.createdAt.toISOString(),
    pinned:               m.pinned,
    pinnedAt:             m.pinnedAt?.toISOString() ?? null,
    notificationsEnabled: m.notificationsEnabled,
    isActive:             (statsMap.get(m.tmdbId)?.latest?.getTime() ?? 0) >= thirtyMinutesAgo.getTime(),
  }))

  return NextResponse.json(result)
}
