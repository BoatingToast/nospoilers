import { prisma } from '@/lib/db'
import { genreKeys, researchKeys, tastes } from '@/lib/lumi'
import { publishTrends, researchTopics, minimumAudience, type AudienceRow } from '@/lib/lumi-research'

const genres = genreKeys()
const genreLabels = (prefix: string, suffix = '') => Object.fromEntries(
  genres.map(name => [prefix + ':' + name, name[0].toUpperCase() + name.slice(1) + suffix]),
)
const groups = {
  'Genres requested': genreLabels('want'),
  'What viewers ask for': researchTopics,
  'Genre and runtime in one request': genreLabels('short', ' · up to 120 min'),
  'Picks marked “More like this”': genreLabels('like'),
  'Picks marked “Less like this”': genreLabels('pass'),
}

export function filmSignals(genreIds: number[], liked: boolean) {
  const keys = genres.filter(genre => genreIds.includes(Number(tastes[genre as keyof typeof tastes])))
  return keys.map(genre => (liked ? 'like:' : 'pass:') + genre)
}

export const signalLabels: Record<string, string> = Object.fromEntries(
  Object.values(groups).flatMap(labels => Object.entries(labels).map(([key, label]) => [
    key, key.startsWith('like:') ? 'More like · ' + label : key.startsWith('pass:') ? 'Less like · ' + label : label,
  ])),
)

export async function recordSignals(userId: string, keys: string[], at: Date) {
  if (!keys.length) return
  // Consent and withdrawal lock the same row. An in-flight chat cannot
  // repopulate research after withdrawal or a later re-enrollment.
  await prisma.$transaction(async db => {
    const [row] = await db.$queryRaw<{ since: Date | null }[]>`
      SELECT "researchSince" AS since FROM "LumiMemory" WHERE "userId" = ${userId} FOR UPDATE
    `
    if (!row?.since || row.since > at) return
    const labels = [...new Set(keys)].filter(key => Object.hasOwn(signalLabels, key))
    if (!labels.length) return
    await db.lumiSignal.createMany({
      data: labels.map(key => ({ userId, key, lastAt: at })), skipDuplicates: true,
    })
    await db.lumiSignal.updateMany({
      where: { userId, key: { in: labels }, lastAt: { lt: at } }, data: { lastAt: at },
    })
  })
}

export function recordRequest(userId: string, text: string, at: Date) {
  return recordSignals(userId, researchKeys(text), at)
}

export function cutoff() {
  return new Date(Date.now() - 90 * 86400000)
}

export async function audiencePulse() {
  // Group in Postgres. No account rows or user-defined filters reach the client.
  const start = cutoff()
  const rows = await prisma.$queryRaw<AudienceRow[]>`
    SELECT COALESCE(s."key", 'total') AS key, COUNT(DISTINCT s."userId")::int AS members
    FROM "LumiSignal" s JOIN "LumiMemory" m ON m."userId" = s."userId"
    WHERE s."lastAt" >= ${start.toISOString()}::timestamp AND s."lastAt" >= m."researchSince"
    GROUP BY GROUPING SETS ((s."key"), ())
  `
  const total = rows.find(row => row.key === 'total')?.members ?? 0
  return {
    audience: total < minimumAudience ? null : Math.floor(total / 10) * 10,
    groups: Object.entries(groups).map(([name, labels]) => ({
      name, rows: publishTrends(rows, total, labels).slice(0, 6),
    })).filter(group => group.rows.length),
  }
}
