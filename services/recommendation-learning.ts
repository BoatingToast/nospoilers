import { prisma } from '@/lib/db'
import {
  correction, inControlGroup, labelOutcome, sampleWeights, seededRandom, toArray, trainRanker,
  type Observation, type RankerState,
} from '@/lib/recommender/learner'
import type { ScoreParts } from '@/lib/recommender/engine'
import { USAGE_RETENTION_DAYS } from '@/lib/usage-events'

const DAY = 86_400_000
const RANKER_TTL = 5 * 60_000
/** People need a few days to save or watch a film before silence means much. */
const SETTLE_DAYS = 3
const OUTCOME_DAYS = 14
const MAX_TRAINING_ROWS = 30_000
export const SHIPPED = 'shipped'

const today = () => new Date(new Date().toISOString().slice(0, 10))

// ─── Serving ─────────────────────────────────────────────────────────────────

interface ActiveRanker { version: string; state: RankerState }
let cached: { at: number; value: Promise<ActiveRanker | null> } | undefined

async function readRanker(): Promise<ActiveRanker | null> {
  // The newest run decides. If it was rejected, the shipped ranking is back in
  // use, so a model that stops helping removes itself within a day.
  const latest = await prisma.rankerVersion.findFirst({ orderBy: { createdAt: 'desc' } })
  if (!latest?.accepted) return null
  return { version: latest.id, state: { mean: latest.mean, covariance: latest.covariance as number[][] } }
}

function activeRanker(): Promise<ActiveRanker | null> {
  if (!cached || Date.now() - cached.at > RANKER_TTL) {
    // Learning must never take recommendations down, including before its
    // migration has run.
    cached = { at: Date.now(), value: readRanker().catch(() => null) }
  }
  return cached.value
}

export interface MemberRanker {
  version: string
  isControl: boolean
  /** The best current estimate, used for the match percentage. */
  expected: (parts: ScoreParts) => number
  /** A plausible draw, used for order, so uncertain signals get tried out. */
  explored: (parts: ScoreParts) => number
}

export async function rankerFor(userId: string): Promise<MemberRanker> {
  const isControl = inControlGroup(userId)
  const ranker = isControl ? null : await activeRanker()
  if (!ranker) return { version: SHIPPED, isControl, expected: () => 0, explored: () => 0 }
  // One draw per member per day keeps shelves steady between visits.
  const random = seededRandom(`${ranker.version}:${userId}:${today().toISOString()}`)
  const draw = sampleWeights(ranker.state, random)
  return {
    version: ranker.version,
    isControl,
    expected: parts => correction(ranker.state.mean, toArray(parts)),
    explored: parts => correction(draw, toArray(parts)),
  }
}

// ─── Recording ───────────────────────────────────────────────────────────────

export interface ShownFilm {
  tmdbId: number
  surface: string
  position: number
  value: number
  parts: ScoreParts
}

/**
 * Record what was sent to a member. Returns film-and-surface keys mapped to
 * exposure IDs, or nothing when the member opted out or recording failed.
 */
export async function recordExposures(
  userId: string, shown: ShownFilm[], ranker: Pick<MemberRanker, 'version' | 'isControl'>, graphVersion: string,
): Promise<Map<string, string>> {
  try {
    if (shown.length === 0 || await prisma.usageOptOut.findUnique({ where: { userId } })) return new Map()
    const day = today()
    await prisma.recommendationExposure.createMany({
      data: shown.map(({ tmdbId, surface, position, value, parts }) => ({
        userId, tmdbId, surface, position, value, features: toArray(parts), day,
        rankerVersion: ranker.version, isControl: ranker.isControl, graphVersion,
      })),
      // The first showing of the day is the one that is kept.
      skipDuplicates: true,
    })
    const rows = await prisma.recommendationExposure.findMany({
      where: { userId, day, tmdbId: { in: shown.map(film => film.tmdbId) } },
      select: { id: true, tmdbId: true, surface: true },
    })
    return new Map(rows.map(row => [`${row.surface}:${row.tmdbId}`, row.id]))
  } catch (error) {
    console.error('[recommendation-learning]', error instanceof Error ? error.name : 'Unknown error')
    return new Map()
  }
}

/** Mark the member's own exposures as seen or opened. Others are ignored. */
export async function markExposures(userId: string, seen: string[], opened: string[]) {
  const now = new Date()
  await prisma.$transaction([
    prisma.recommendationExposure.updateMany({
      where: { userId, id: { in: [...seen, ...opened] }, seenAt: null }, data: { seenAt: now },
    }),
    prisma.recommendationExposure.updateMany({
      where: { userId, id: { in: opened }, openedAt: null }, data: { openedAt: now },
    }),
  ])
}

// ─── Learning ────────────────────────────────────────────────────────────────

/** Join each film a member saw to what they did with it afterwards. */
export async function collectObservations(now = Date.now()): Promise<Array<Observation & { isControl: boolean }>> {
  const exposures = await prisma.recommendationExposure.findMany({
    where: {
      seenAt: { not: null, gte: new Date(now - USAGE_RETENTION_DAYS * DAY), lt: new Date(now - SETTLE_DAYS * DAY) },
    },
    orderBy: { seenAt: 'desc' },
    take: MAX_TRAINING_ROWS,
  })
  if (exposures.length === 0) return []
  const where = {
    userId: { in: [...new Set(exposures.map(row => row.userId))] },
    tmdbId: { in: [...new Set(exposures.map(row => row.tmdbId))] },
  }
  const [saves, ratings, feedback] = await Promise.all([
    prisma.watchlistItem.findMany({ where, select: { userId: true, tmdbId: true, addedAt: true } }),
    prisma.movieRating.findMany({ where, select: { userId: true, tmdbId: true, score: true, createdAt: true } }),
    prisma.recommendation.findMany({
      where: { ...where, feedback: { isNot: null } },
      select: { userId: true, tmdbId: true, feedback: { select: { feedback: true, createdAt: true } } },
    }),
  ])
  const key = (row: { userId: string; tmdbId: number }) => `${row.userId}:${row.tmdbId}`
  const saved = new Map(saves.map(row => [key(row), row.addedAt]))
  const rated = new Map(ratings.map(row => [key(row), row]))
  const answered = new Map(feedback.map(row => [key(row), row.feedback!]))

  // A film can appear on several shelves. Its outcome counts once, for the
  // place the member saw it first, so popular films are not counted twice.
  const first = new Map<string, (typeof exposures)[number]>()
  for (const row of exposures) {
    const earlier = first.get(key(row))
    if (!earlier || row.seenAt! < earlier.seenAt!) first.set(key(row), row)
  }
  return [...first.values()].flatMap(row => {
    const seenAt = row.seenAt!.getTime()
    const followed = (at: Date | undefined) => at !== undefined
      && at.getTime() >= seenAt && at.getTime() < seenAt + OUTCOME_DAYS * DAY
    const rating = rated.get(key(row))
    const answer = answered.get(key(row))
    const outcome = labelOutcome({
      opened: row.openedAt !== null,
      saved: followed(saved.get(key(row))),
      rating: rating && followed(rating.createdAt) ? rating.score : null,
      feedback: answer && followed(answer.createdAt) ? answer.feedback : null,
    })
    return outcome ? [{
      userId: row.userId, shownAt: seenAt, value: row.value, features: row.features,
      position: row.position, isControl: row.isControl, ...outcome,
    }] : []
  })
}

/** Nightly: learn from settled outcomes, keep the result only if it helps. */
export async function learnFromExposures() {
  const { state, report } = trainRanker(await collectObservations())
  await prisma.rankerVersion.create({ data: {
    mean: state.mean, covariance: state.covariance, accepted: report.accepted, reason: report.reason,
    observations: report.observations, people: report.people, positives: report.positives,
    shippedLoss: report.shippedLoss, learnedLoss: report.learnedLoss,
  } })
  await prisma.recommendationExposure.deleteMany({ where: { OR: [
    { createdAt: { lt: new Date(Date.now() - USAGE_RETENTION_DAYS * DAY) } },
    // Sent but never on screen.
    { seenAt: null, createdAt: { lt: new Date(Date.now() - 2 * DAY) } },
  ] } })
  return report
}

/** How the learned ranking compares with the control group. For admins. */
export async function learningReport() {
  const [runs, stored, seen, observations] = await Promise.all([
    prisma.rankerVersion.findMany({
      orderBy: { createdAt: 'desc' }, take: 14,
    }),
    prisma.recommendationExposure.count(),
    prisma.recommendationExposure.count({ where: { seenAt: { not: null } } }),
    collectObservations(),
  ])
  const arm = (isControl: boolean) => {
    const rows = observations.filter(item => item.isControl === isControl)
    return {
      people: new Set(rows.map(item => item.userId)).size,
      films: rows.length,
      positives: rows.filter(item => item.label === 1).length,
    }
  }
  return { runs, stored, seen, learned: arm(false), control: arm(true) }
}
