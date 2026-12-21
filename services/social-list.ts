import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { computeTasteMatch, extractTasteInput } from './taste-match'
import { getPersonalityBySlug } from './personality'

export type SocialListMode = 'friends' | 'followers' | 'following'
export type SocialSort = 'newest' | 'oldest' | 'alpha' | 'match'

interface SocialListOptions {
  userId: string
  mode: SocialListMode
  sort: SocialSort
  search: string
  onlyFriends: boolean
  limit: number
  cursor: string | null
}

function edges(userId: string, mode: SocialListMode) {
  if (mode === 'followers') return Prisma.sql`
    SELECT "followerId" AS "userId", "createdAt" FROM "UserFollow" WHERE "followingId" = ${userId}
  `
  if (mode === 'following') return Prisma.sql`
    SELECT "followingId" AS "userId", "createdAt" FROM "UserFollow" WHERE "followerId" = ${userId}
  `
  return Prisma.sql`
    SELECT "userBId" AS "userId", "createdAt" FROM "Friendship" WHERE "userAId" = ${userId}
    UNION ALL
    SELECT "userAId" AS "userId", "createdAt" FROM "Friendship" WHERE "userBId" = ${userId}
  `
}

// Match the seven-dimension, genre, and preference weights in taste-match.ts.
// SQL ranks candidate ids; only the selected page receives detailed enrichment.
function tasteScore(userId: string) {
  return Prisma.sql`
    LEFT JOIN "TasteProfile" own_dna ON own_dna."userId" = ${userId}
    LEFT JOIN "TasteProfile" other_dna ON other_dna."userId" = u.id
    LEFT JOIN "UserPreferences" own_pref ON own_pref."userId" = ${userId}
    LEFT JOIN "UserPreferences" other_pref ON other_pref."userId" = u.id
    CROSS JOIN LATERAL (
      SELECT COALESCE(
        (SELECT COUNT(*)::float FROM (
          SELECT lower(g) FROM unnest(own_pref.genres) g
          INTERSECT SELECT lower(g) FROM unnest(other_pref.genres) g
        ) intersection) / NULLIF((SELECT COUNT(*) FROM (
          SELECT lower(g) FROM unnest(own_pref.genres) g
          UNION SELECT lower(g) FROM unnest(other_pref.genres) g
        ) combined), 0), 1) AS overlap
    ) genre
    CROSS JOIN LATERAL (
      SELECT CASE WHEN own_dna.id IS NULL OR other_dna.id IS NULL THEN floor(genre.overlap * 85 + 0.5)
      ELSE floor(GREATEST(0, LEAST(100,
        (1 - sqrt(
          power(own_dna."suspenseScore" - other_dna."suspenseScore", 2) +
          power(own_dna."emotionalImpactScore" - other_dna."emotionalImpactScore", 2) +
          power(own_dna."complexityScore" - other_dna."complexityScore", 2) +
          power(own_dna."humorScore" - other_dna."humorScore", 2) +
          power(own_dna."realismScore" - other_dna."realismScore", 2) +
          power(own_dna."actionScore" - other_dna."actionScore", 2) +
          power(own_dna."darknessScore" - other_dna."darknessScore", 2)
        ) / sqrt(567.0)) * 60 + genre.overlap * 25 +
        CASE WHEN own_pref.pacing = other_pref.pacing AND own_pref.pacing <> '' THEN 7.5 ELSE 0 END +
        CASE WHEN own_pref.tone = other_pref.tone AND own_pref.tone <> '' THEN 7.5 ELSE 0 END
      )) + 0.5) END AS score
    ) taste_rank
  `
}

function decodeCursor(cursor: string | null, sort: SocialSort): { id: string; value: string | number | Date } | null {
  if (!cursor) return null
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { id: string; value: unknown; sort: string }
    if (typeof value.id !== 'string' || value.sort !== sort) return null
    if (sort === 'match') return typeof value.value === 'number' && Number.isFinite(value.value) ? { id: value.id, value: value.value } : null
    if (typeof value.value !== 'string') return null
    if (sort === 'alpha') return { id: value.id, value: value.value }
    const date = new Date(value.value)
    return Number.isFinite(date.getTime()) ? { id: value.id, value: date } : null
  } catch {
    return null
  }
}

export async function getSocialList(options: SocialListOptions) {
  const { userId, mode, sort, search, onlyFriends, cursor, limit } = options
  const direction = sort === 'oldest' || sort === 'alpha' ? Prisma.sql`ASC` : Prisma.sql`DESC`
  const comparison = sort === 'oldest' || sort === 'alpha' ? Prisma.sql`>` : Prisma.sql`<`
  const sortColumn = sort === 'alpha' ? Prisma.sql`lower(COALESCE(u."displayName", u.username))`
    : sort === 'match' ? Prisma.sql`taste_rank.score` : Prisma.sql`e."createdAt"`
  const matchJoin = sort === 'match' ? tasteScore(userId) : Prisma.empty
  const filters = Prisma.sql`
    ${search ? Prisma.sql`AND (strpos(lower(u.username), lower(${search})) > 0 OR strpos(lower(u."displayName"), lower(${search})) > 0)` : Prisma.empty}
    ${onlyFriends ? Prisma.sql`AND EXISTS (SELECT 1 FROM "Friendship" f WHERE
      (f."userAId" = ${userId} AND f."userBId" = u.id) OR (f."userBId" = ${userId} AND f."userAId" = u.id))` : Prisma.empty}
  `
  const previous = decodeCursor(cursor, sort)
  const cursorValue = previous?.value instanceof Date
    ? Prisma.sql`${previous.value.toISOString()}::timestamp`
    : previous ? Prisma.sql`${previous.value}` : Prisma.empty
  const after = previous ? Prisma.sql`WHERE ("sortValue", "userId") ${comparison} (${cursorValue}, ${previous.id})` : Prisma.empty
  const [ranked, totals, me] = await Promise.all([
    prisma.$queryRaw<Array<{ userId: string; createdAt: Date; sortValue: string | number | Date }>>`
      WITH edges AS (${edges(userId, mode)}), candidates AS (
        SELECT e."userId", e."createdAt", ${sortColumn} AS "sortValue"
        FROM edges e JOIN "User" u ON u.id = e."userId"
        ${matchJoin}
        WHERE TRUE ${filters}
      ) SELECT * FROM candidates ${after}
      ORDER BY "sortValue" ${direction}, "userId" ${direction} LIMIT ${limit + 1}
    `,
    prisma.$queryRaw<Array<{ total: bigint }>>`
      WITH edges AS (${edges(userId, mode)}) SELECT COUNT(*) AS total
      FROM edges e JOIN "User" u ON u.id = e."userId" WHERE TRUE ${filters}
    `,
    prisma.user.findUnique({ where: { id: userId }, select: {
      tasteProfile: true, preferences: { select: { genres: true, pacing: true, tone: true } },
    } }),
  ])
  const hasMore = ranked.length > limit
  const page = ranked.slice(0, limit)
  const users = await prisma.user.findMany({
    where: { id: { in: page.map(row => row.userId) } },
    select: {
      id: true, username: true, displayName: true, avatarUrl: true,
      tasteProfile: true, preferences: { select: { genres: true, pacing: true, tone: true } },
      personality: { select: { primaryType: true } },
      followers: { where: { followerId: userId }, select: { id: true } },
      friendshipsAsA: { where: { userBId: userId }, select: { id: true } },
      friendshipsAsB: { where: { userAId: userId }, select: { id: true } },
      _count: { select: { followers: true, following: true } },
    },
  })
  const myTaste = extractTasteInput(me ?? {})
  const usersById = new Map(users.map(user => [user.id, user]))
  const items = page.flatMap(row => {
    const user = usersById.get(row.userId)
    if (!user) return []
    const personality = user.personality?.primaryType
    return [{
      id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl,
      personality: personality ? getPersonalityBySlug(personality)?.name ?? personality : null,
      genres: user.preferences?.genres.slice(0, 3) ?? [],
      followerCount: user._count.followers, followingCount: user._count.following,
      isFollowing: user.followers.length > 0,
      isFriend: user.friendshipsAsA.length > 0 || user.friendshipsAsB.length > 0,
      tasteMatch: computeTasteMatch(myTaste, extractTasteInput(user)),
      ...(mode === 'friends' ? { friendSince: row.createdAt.toISOString() } : { followedAt: row.createdAt.toISOString() }),
    }]
  })
  const last = page.at(-1)
  const nextCursor = hasMore && last ? Buffer.from(JSON.stringify({ id: last.userId, value: last.sortValue, sort })).toString('base64url') : null
  return { [mode]: items, total: Number(totals[0]?.total ?? 0), hasMore, nextCursor }
}
