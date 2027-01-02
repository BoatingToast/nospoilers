import type { LumiRadar } from '@prisma/client'
import { prisma } from '@/lib/db'
import { cleanBrief, freshMatches, radarLabel, type Brief } from '@/lib/lumi'
import { lumiPicks } from './lumi'
import { mapLimited } from './taste-engine'
import { cutoff } from './lumi-research'

export function ruleFrom(input: unknown) {
  const brief = cleanBrief(input)
  const rule: Brief = { tastes: [...brief.tastes].sort(), limit: brief.limit, watchlist: !!brief.watchlist }
  return JSON.stringify(rule)
}

export async function listRadars(userId: string) {
  const rows = await prisma.lumiRadar.findMany({ where: { userId }, orderBy: { id: 'asc' } })
  return rows.map(({ id, filter, paused, matches, checkedAt }) => ({
    id, name: radarLabel(JSON.parse(filter)), paused, matches, checkedAt,
  }))
}

export async function saveRadar(userId: string, input: unknown, initial: number[]) {
  const filter = ruleFrom(input)
  return prisma.$transaction(async db => {
    await db.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`
    const existing = await db.lumiRadar.findUnique({ where: { userId_filter: { userId, filter } } })
    if (existing) return existing.paused ? 'paused' : 'active'
    if (await db.lumiRadar.count({ where: { userId } }) >= 3) return 'limit'
    await db.lumiRadar.create({ data: {
      userId, filter, seen: [...new Set(initial)], nextCheck: new Date(),
    } })
    return 'saved'
  })
}

export async function refreshRadar(rule: LumiRadar, now: Date) {
  const brief = cleanBrief(JSON.parse(rule.filter))
  const { films } = await lumiPicks(rule.userId, brief, rule.seen, undefined, false, true)
  const { fresh, seen } = freshMatches(rule.seen, films)
  const tomorrow = new Date(now)
  tomorrow.setUTCHours(0, 0, 0, 0)
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
  return prisma.$transaction(async db => {
    // Publish results and the alert together only if the search is still active
    // and unchanged. Two cron invocations cannot alert on the same run twice.
    const claimed = await db.lumiRadar.updateMany({
      where: { id: rule.id, userId: rule.userId, updatedAt: rule.updatedAt, paused: false, nextCheck: { lte: now } },
      data: { checkedAt: now, nextCheck: tomorrow, seen, ...(fresh.length && { matches: fresh }) },
    })
    if (!claimed.count || !fresh.length) return 0
    const preference = await db.notificationPreference.findUnique({ where: { userId: rule.userId } })
    if (preference?.recsRefreshed !== false) {
      await db.notification.create({ data: {
        recipientId: rule.userId, actorId: rule.userId, type: 'lumi_radar',
        metadata: { count: fresh.length, filter: radarLabel(brief) },
      } })
    }
    return fresh.length
  })
}

export async function checkRadars() {
  await prisma.lumiSignal.deleteMany({ where: { lastAt: { lt: cutoff() } } })
  const now = new Date()
  const started = Date.now()
  let checked = 0
  let failed = 0
  let matches = 0
  // Leave capacity for interactive traffic. Oldest-due rules run first, and a
  // failed catalog fetch cannot starve the next member.
  while (Date.now() - started < 40000) {
    const due = await prisma.lumiRadar.findMany({
      where: { paused: false, nextCheck: { lte: now } },
      orderBy: [{ nextCheck: 'asc' }, { id: 'asc' }], take: 2,
    })
    if (!due.length) break
    await mapLimited(due, 2, async rule => {
      try {
        const count = await refreshRadar(rule, now)
        matches += count
        checked++
      } catch {
        failed++
        await prisma.lumiRadar.updateMany({
          where: { id: rule.id, updatedAt: rule.updatedAt }, data: { nextCheck: new Date(now.getTime() + 3600000) },
        })
      }
    })
  }
  return { checked, matches, failed }
}
