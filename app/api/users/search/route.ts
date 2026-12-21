import { boundedInteger } from '@/lib/request-limits'
/**
 * GET /api/users/search
 *
 * Query params:
 *   q       — search query (username or displayName)
 *   filter  — 'all' | 'following' | 'friends' | 'followers'
 *   sort    — 'most_followers' | 'newest' | 'compatible' | 'alphabetical'
 *   limit   — max results (default 24, max 50)
 *
 * Uses getToken() (not getServerSession) for reliable Next.js 15 App Router auth.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getToken }                   from '@/lib/get-auth-token'
import { prisma }                     from '@/lib/db'
import type { Prisma } from '@prisma/client'

export async function GET(req: NextRequest) {
  const token = await getToken({ req })
  const myId  = (token?.id as string | undefined) ?? null

  const url    = req.nextUrl
  const q      = url.searchParams.get('q')?.trim() ?? ''
  const filter = url.searchParams.get('filter') ?? 'all'
  const sort   = url.searchParams.get('sort')   ?? 'most_followers'
  const limit  = boundedInteger(url.searchParams.get('limit'), 24, 50)

  const relationship: Prisma.UserWhereInput = !myId ? {} :
    filter === 'following' ? { followers: { some: { followerId: myId } } } :
    filter === 'followers' ? { following: { some: { followingId: myId } } } :
    filter === 'friends' ? { OR: [
      { friendshipsAsA: { some: { userBId: myId } } },
      { friendshipsAsB: { some: { userAId: myId } } },
    ] } : {}
  const baseWhere: Prisma.UserWhereInput = {
    onboardingCompleted: true,
    id: { not: myId ?? '__nobody__' },
    AND: [relationship, ...(q ? [{ OR: [
      { username: { contains: q, mode: 'insensitive' as const } },
      { displayName: { contains: q, mode: 'insensitive' as const } },
    ] }] : [])],
  }

  let orderBy: object = { followers: { _count: 'desc' as const } }
  if (sort === 'newest')       orderBy = { createdAt: 'desc' as const }
  if (sort === 'alphabetical') orderBy = { username: 'asc' as const }

  const users = await prisma.user.findMany({
    where:   baseWhere,
    orderBy,
    take:    limit,
    select: {
      id:          true,
      username:    true,
      displayName: true,
      avatarUrl:   true,
      createdAt:   true,
      personality: { select: { primaryType: true } },
      preferences: { select: { genres: true } },
      _count:      { select: { followers: true, following: true } },
    },
  })

  // Enrich with follow/friend status relative to session user
  let followingSet = new Set<string>()
  let friendSet    = new Set<string>()

  if (myId && users.length > 0) {
    const userIds = users.map(u => u.id)
    const [followRows, friendRows] = await Promise.all([
      prisma.userFollow.findMany({
        where:  { followerId: myId, followingId: { in: userIds } },
        select: { followingId: true },
      }),
      prisma.friendship.findMany({
        where: {
          OR: [
            { userAId: myId, userBId: { in: userIds } },
            { userBId: myId, userAId: { in: userIds } },
          ],
        },
        select: { userAId: true, userBId: true },
      }),
    ])
    followingSet = new Set(followRows.map(r => r.followingId))
    friendSet    = new Set(friendRows.map(r => r.userAId === myId ? r.userBId : r.userAId))
  }

  return NextResponse.json(users.map(u => ({
    id:             u.id,
    username:       u.username,
    displayName:    u.displayName   ?? null,
    avatarUrl:      u.avatarUrl     ?? null,
    personality:    u.personality?.primaryType ?? null,
    topGenre:       u.preferences?.genres?.[0] ?? null,
    followerCount:  u._count.followers,
    followingCount: u._count.following,
    isFollowing:    followingSet.has(u.id),
    isFriend:       friendSet.has(u.id),
    joinedAt:       u.createdAt.toISOString(),
  })))
}
