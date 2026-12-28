import { prisma } from '@/lib/db'
import { USAGE_RETENTION_DAYS } from '@/lib/usage-events'
import { collectEntertainmentData } from '@/services/entertainment-data'
import { learnFromExposures } from '@/services/recommendation-learning'

export const runtime = 'nodejs'
export const maxDuration = 60

// Run independently of external catalog credentials. Each batch commits separately
// so a timeout leaves completed work intact and concurrent workers can skip locked rows.
async function expireUsage() {
  const cutoff = new Date(Date.now() - USAGE_RETENTION_DAYS * 86_400_000)
  const deadline = Date.now() + 40_000
  let deleted = 0
  do {
    const count = await prisma.$executeRaw`
      DELETE FROM "UsageEvent" WHERE id IN (
        SELECT id FROM "UsageEvent" WHERE "createdAt" < ${cutoff}
        ORDER BY "createdAt" LIMIT 10000 FOR UPDATE SKIP LOCKED
      )`
    deleted += count
    if (count < 10000) break
  } while (Date.now() < deadline)
  return deleted
}

export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET
  if (!expected || request.headers.get('authorization') !== `Bearer ${expected}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }
  // Learning runs first because it is quick, and neither job may stop the other.
  const learning = await learnFromExposures().catch(error => {
    console.error('[cron/learn]', error instanceof Error ? error.name : 'Unknown error')
    return null
  })
  try {
    const [result, expiredEvents] = await Promise.all([
      collectEntertainmentData(),
      expireUsage().catch(error => {
        console.error('[cron/usage-retention]', error instanceof Error ? error.name : 'Unknown error')
        return null
      }),
    ])
    return Response.json({ ...result, learning, expiredEvents }, { status: result.status === 'failed' ? 502 : 200 })
  } catch (error) {
    console.error('[cron/collect-entertainment]', error instanceof Error ? error.name : 'Unknown error')
    return Response.json({ error: 'Collection failed.' }, { status: 500 })
  }
}
