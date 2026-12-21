import { boundedInteger } from '@/lib/request-limits'
/**
 * GET /api/spoiler-zones/popular
 *
 * Returns the most active Spoiler Zones across the platform.
 * Ranked by: message activity in the last 7 days, then total members.
 */

import { NextResponse } from 'next/server'
import { prisma }       from '@/lib/db'

export async function GET(req: Request) {
  const url   = new URL(req.url)
  const limit = boundedInteger(url.searchParams.get('limit'), 24, 50)

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)

  // Recent message activity grouped by tmdbId
  const recentActivity = await prisma.spoilerZoneMessage.groupBy({
    by:      ['tmdbId'],
    where:   { isDeleted: false, createdAt: { gte: sevenDaysAgo } },
    _count:  { id: true },
    _max: { createdAt: true },
    orderBy: { _count: { id: 'desc' } },
    take:    limit * 2,   // fetch more to merge with member counts
  })

  if (recentActivity.length === 0) return NextResponse.json([])

  const tmdbIds = recentActivity.map(r => r.tmdbId)

  // Batch: member counts + last message time + movie info (from any membership row)
  const [memberCounts, movieInfo] = await Promise.all([
    prisma.spoilerZoneMembership.groupBy({
      by: ['tmdbId'], where: { tmdbId: { in: tmdbIds } }, _count: { id: true },
    }),
    prisma.$queryRaw<Array<{ tmdbId: number; movieTitle: string; moviePoster: string | null }>>`
      SELECT DISTINCT ON ("tmdbId") "tmdbId", "movieTitle", "moviePoster"
      FROM "SpoilerZoneMembership"
      WHERE "tmdbId" = ANY(${tmdbIds}::int[])
      ORDER BY "tmdbId", "createdAt", id
    `,
  ])
  const memberMap = new Map(memberCounts.map(row => [row.tmdbId, row._count.id]))
  const movieMap = new Map(movieInfo.map(row => [row.tmdbId, row]))
  const activityMap = new Map(recentActivity.map(row => [row.tmdbId, row]))

  const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000)

  const zones = tmdbIds
    .map(id => {
      const movie = movieMap.get(id)
      if (!movie?.movieTitle) return null
      const lastActivityDate = activityMap.get(id)?._max.createdAt
      return {
        tmdbId:       id,
        movieTitle:   movie.movieTitle,
        moviePoster:  movie.moviePoster,
        memberCount:  memberMap.get(id)   ?? 0,
        weeklyMessages: activityMap.get(id)?._count.id ?? 0,
        lastActivity: lastActivityDate?.toISOString() ?? null,
        isActive:     lastActivityDate ? lastActivityDate >= thirtyMinutesAgo : false,
      }
    })
    .filter(Boolean)
    .sort((a, b) => {
      // Primary: weekly message count; secondary: member count
      if (b!.weeklyMessages !== a!.weeklyMessages) return b!.weeklyMessages - a!.weeklyMessages
      return b!.memberCount - a!.memberCount
    })
    .slice(0, limit)

  return NextResponse.json(zones)
}
