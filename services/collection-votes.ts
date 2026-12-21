import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import type { VoteType, VoteResult } from '@/types'

// ─── Cast / change a vote ─────────────────────────────────────────────────────

export async function castVote(
  userId:       string,
  collectionId: string,
  voteType:     VoteType,
): Promise<VoteResult> {
  return prisma.$transaction(async tx => {
    const collection = await lockCollection(tx, collectionId)
    if (collection.userId === userId) throw new Error('Cannot vote on your own collection')
    await tx.collectionVote.upsert({
      where: { userId_collectionId: { userId, collectionId } },
      create: { userId, collectionId, voteType },
      update: { voteType },
    })
    const stats = await recalcAnalytics(tx, collectionId)
    return { ...stats, userVote: voteType }
  })
}

export async function removeVote(userId: string, collectionId: string): Promise<VoteResult> {
  return prisma.$transaction(async tx => {
    await lockCollection(tx, collectionId)
    await tx.collectionVote.deleteMany({ where: { userId, collectionId } })
    const stats = await recalcAnalytics(tx, collectionId)
    return { ...stats, userVote: null }
  })
}

async function lockCollection(tx: Prisma.TransactionClient, collectionId: string) {
  // Serialize mutations for this collection across application instances.
  const [collection] = await tx.$queryRaw<Array<{ userId: string; isPublic: boolean }>>`
    SELECT "userId", "isPublic" FROM "Collection" WHERE id = ${collectionId} FOR NO KEY UPDATE
  `
  if (!collection?.isPublic) throw new Error('Collection not found')
  return collection
}

// ─── Get the viewing user's current vote ─────────────────────────────────────

export async function getUserVote(
  userId:       string,
  collectionId: string,
): Promise<VoteType | null> {
  const row = await prisma.collectionVote.findUnique({
    where:  { userId_collectionId: { userId, collectionId } },
    select: { voteType: true },
  })
  return (row?.voteType as VoteType) ?? null
}

// ─── Recalculate + persist analytics ─────────────────────────────────────────

async function recalcAnalytics(tx: Prisma.TransactionClient, collectionId: string) {
  const counts = await tx.collectionVote.groupBy({
    by: ['voteType'], where: { collectionId }, _count: { _all: true },
  })
  const upvotes = counts.find(row => row.voteType === 'upvote')?._count._all ?? 0
  const downvotes = counts.find(row => row.voteType === 'downvote')?._count._all ?? 0

  const score           = upvotes - downvotes
  const popularityScore = wilsonScore(upvotes, downvotes)

  await tx.collectionAnalytics.upsert({
    where:  { collectionId },
    create: { collectionId, upvotes, downvotes, score, popularityScore },
    update: { upvotes, downvotes, score, popularityScore },
  })

  return { upvotes, downvotes, score }
}

// ─── Track a view ─────────────────────────────────────────────────────────────

export async function trackView(collectionId: string): Promise<void> {
  await prisma.collectionAnalytics.upsert({
    where:  { collectionId },
    create: { collectionId, views: 1 },
    update: { views: { increment: 1 } },
  }).catch(() => {}) // never throw — fire-and-forget
}

// ─── Wilson score lower bound (one-sided, 95 % confidence) ───────────────────
// Returns a 0–100 float — higher means more confident popularity.

function wilsonScore(upvotes: number, downvotes: number): number {
  const n = upvotes + downvotes
  if (n === 0) return 0
  const z    = 1.645                  // 95 % z-score
  const phat = upvotes / n
  const discriminant = (phat * (1 - phat) + (z * z) / (4 * n)) / n
  const lower = (phat + (z * z) / (2 * n) - z * Math.sqrt(discriminant)) / (1 + (z * z) / n)
  return Math.round(lower * 1000) / 10  // 0–100, one decimal place
}
