/**
 * Social Activity Feed
 * ──────────────────────
 * Fetches the activity stream for all users the current user follows,
 * filtered by each user's privacy settings.
 *
 * Privacy: "public" activities show to everyone;
 *          "friends" activities show only to mutual friends;
 *          "private" activities are hidden from everyone else.
 */

import { prisma } from '@/lib/db'
import type { ActivityEventItem } from '@/types'

export interface FriendFeedItem extends ActivityEventItem {
  authorUsername:  string
  authorAvatarUrl: string | null
  likeCount:       number
  userLiked:       boolean
}

export const FEED_ACTIVITY_TYPES = [
  'rated_movie',
  'added_to_watchlist',
  'created_collection',
  'earned_achievement',
  'added_favorite',
  'personality_assigned',
  'onboarding_completed',
  'followed_user',
  'joined_spoiler_zone',
  'updated_top_five',
  'watched_movie',
] as const

export async function getFriendsFeed(
  userId: string,
  limit = 40,
): Promise<FriendFeedItem[]> {
  // Filter the follow graph and privacy in PostgreSQL before materializing events.
  // Missing privacy rows retain the existing public default.
  const events = await prisma.activityEvent.findMany({
    where: {
      type: { in: [...FEED_ACTIVITY_TYPES] },
      user: {
        followers: { some: { followerId: userId } },
        OR: [
          { privacy: { is: null } },
          { privacy: { activity: 'public' } },
          {
            privacy: { activity: 'friends' },
            OR: [
              { friendshipsAsA: { some: { userBId: userId } } },
              { friendshipsAsB: { some: { userAId: userId } } },
            ],
          },
        ],
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    select: {
      id: true, type: true, data: true, createdAt: true,
      user: { select: { username: true, avatarUrl: true } },
    },
  })
  if (events.length === 0) return []

  // Fetch like counts for these events + whether viewer liked each
  const eventIds = events.map(e => e.id)
  const [likeCounts, userLikes] = await Promise.all([
    prisma.activityLike.groupBy({
      by:     ['activityEventId'],
      where:  { activityEventId: { in: eventIds } },
      _count: { id: true },
    }),
    prisma.activityLike.findMany({
      where: { activityEventId: { in: eventIds }, userId },
      select: { activityEventId: true },
    }),
  ])
  const likeCountMap = new Map(likeCounts.map(r => [r.activityEventId, r._count.id]))
  const likedSet     = new Set(userLikes.map(r => r.activityEventId))

  return events.map(e => {
    return {
      id:              e.id,
      type:            e.type,
      data:            e.data as Record<string, unknown>,
      createdAt:       e.createdAt.toISOString(),
      authorUsername:  e.user.username,
      authorAvatarUrl: e.user.avatarUrl,
      likeCount:       likeCountMap.get(e.id) ?? 0,
      userLiked:       likedSet.has(e.id),
    }
  })
}
