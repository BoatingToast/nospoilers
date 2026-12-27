/**
 * Learns from what members did with the films they were shown.
 *
 * The shipped formula is the starting point, not something to rediscover: the
 * learner only estimates corrections to it. With no evidence every correction
 * is zero and the ranking is exactly the shipped one. As exposures accumulate,
 * the corrections grow only as far as the evidence supports.
 *
 * This is Bayesian logistic regression with the shipped score as an offset:
 *
 *   P(positive) = sigmoid(value + bias + corrections . features - position)
 *
 * Position is modelled while learning and ignored while ranking, so a film is
 * not credited simply for having been placed first.
 */

export const FEATURES = ['connections', 'readers', 'content', 'genres', 'quality', 'familiarity'] as const
export type FeatureName = (typeof FEATURES)[number]
export type FeatureVector = Record<FeatureName, number>

/** Bias, one correction per feature, then the position effect. */
const SIZE = FEATURES.length + 2
const PRIOR_SD = [1.5, ...FEATURES.map(() => 0.35), 0.5]

export interface Observation {
  userId: string
  shownAt: number
  /** The shipped formula's value, before any learned correction. */
  value: number
  features: number[]
  position: number
  label: 0 | 1
  /** How much the outcome tells us, 0 to 1. Ignoring a film says little. */
  weight: number
}

export interface RankerState {
  mean: number[]
  covariance: number[][]
}

const sigmoid = (value: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, value))))
const dot = (a: number[], b: number[]) => a.reduce((sum, value, index) => sum + value * b[index], 0)

export function priorState(): RankerState {
  return {
    mean: PRIOR_SD.map(() => 0),
    covariance: PRIOR_SD.map((sd, row) => PRIOR_SD.map((_, column) => (row === column ? sd * sd : 0))),
  }
}

export const toArray = (features: FeatureVector) => FEATURES.map(name => features[name])

const design = (item: Pick<Observation, 'features' | 'position'>) =>
  [1, ...item.features, -Math.log2(item.position + 1)]

/** Lower-triangular factor of a symmetric positive definite matrix. */
export function cholesky(matrix: number[][]): number[][] {
  const lower = matrix.map(row => row.map(() => 0))
  for (let i = 0; i < matrix.length; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = matrix[i][j]
      for (let k = 0; k < j; k++) sum -= lower[i][k] * lower[j][k]
      if (i === j) {
        if (!(sum > 0)) throw new Error('Matrix is not positive definite')
        lower[i][i] = Math.sqrt(sum)
      } else lower[i][j] = sum / lower[j][j]
    }
  }
  return lower
}

function solve(lower: number[][], vector: number[]): number[] {
  const forward: number[] = []
  for (let i = 0; i < vector.length; i++) {
    forward[i] = (vector[i] - lower[i].slice(0, i).reduce((sum, value, k) => sum + value * forward[k], 0)) / lower[i][i]
  }
  const result = new Array<number>(vector.length).fill(0)
  for (let i = vector.length - 1; i >= 0; i--) {
    let sum = forward[i]
    for (let k = i + 1; k < vector.length; k++) sum -= lower[k][i] * result[k]
    result[i] = sum / lower[i][i]
  }
  return result
}

/** Fit the corrections by Newton's method and keep their uncertainty. */
export function fit(observations: Observation[], iterations = 25): RankerState {
  const mean = PRIOR_SD.map(() => 0)
  const rows = observations.map(design)
  let lower: number[][] = []
  for (let step = 0; step < iterations; step++) {
    const gradient = mean.map((value, index) => -value / PRIOR_SD[index] ** 2)
    const precision = PRIOR_SD.map((sd, row) => PRIOR_SD.map((_, column) => (row === column ? 1 / sd ** 2 : 0)))
    observations.forEach((item, index) => {
      const row = rows[index]
      const chance = sigmoid(item.value + dot(mean, row))
      const error = item.weight * (item.label - chance)
      const curvature = item.weight * chance * (1 - chance)
      for (let i = 0; i < SIZE; i++) {
        gradient[i] += error * row[i]
        for (let j = 0; j < SIZE; j++) precision[i][j] += curvature * row[i] * row[j]
      }
    })
    lower = cholesky(precision)
    const change = solve(lower, gradient)
    // A bounded step keeps Newton stable when classes are nearly separable.
    const scale = Math.min(1, 2 / Math.max(1e-9, Math.max(...change.map(Math.abs))))
    change.forEach((value, index) => { mean[index] += value * scale })
    if (Math.max(...change.map(Math.abs)) < 1e-6) break
  }
  const identity = PRIOR_SD.map((_, row) => PRIOR_SD.map((__, column) => (row === column ? 1 : 0)))
  const covariance = identity.map(column => solve(lower, column))
  return { mean, covariance }
}

/** The learned change to a film's ranking value. Bias and position do not rank. */
export function correction(weights: number[], features: number[]): number {
  return features.reduce((sum, value, index) => sum + value * weights[index + 1], 0)
}

/** A small seeded generator, so a member's shelf is stable within one day. */
export function seededRandom(seed: string): () => number {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

/** One plausible set of weights given what is known (Thompson sampling). */
export function sampleWeights(state: RankerState, random: () => number): number[] {
  const lower = cholesky(state.covariance)
  const noise = state.mean.map(() => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()))
  return state.mean.map((value, row) => value + lower[row].reduce((sum, factor, column) => sum + factor * noise[column], 0))
}

export function logLoss(observations: Observation[], mean: number[]): number {
  let loss = 0
  let total = 0
  for (const item of observations) {
    const chance = Math.min(1 - 1e-6, Math.max(1e-6, sigmoid(item.value + dot(mean, design(item)))))
    loss -= item.weight * (item.label ? Math.log(chance) : Math.log(1 - chance))
    total += item.weight
  }
  return total > 0 ? loss / total : 0
}

export const MIN_OBSERVATIONS = 400
export const MIN_PEOPLE = 25
export const MIN_POSITIVES = 60

export interface TrainingReport {
  observations: number
  people: number
  positives: number
  /** Log loss on the most recent exposures. Lower is better. */
  shippedLoss: number | null
  learnedLoss: number | null
  accepted: boolean
  reason: string
}

/**
 * Train on older exposures, test on the newest fifth, and accept the result
 * only if it predicts them better than the shipped formula does. The shipped
 * side gets a fitted bias and position too, so features must earn their place.
 */
export function trainRanker(observations: Observation[]): { state: RankerState; report: TrainingReport } {
  const ordered = [...observations].sort((a, b) => a.shownAt - b.shownAt)
  const report: TrainingReport = {
    observations: ordered.length,
    people: new Set(ordered.map(item => item.userId)).size,
    positives: ordered.filter(item => item.label === 1).length,
    shippedLoss: null, learnedLoss: null, accepted: false, reason: '',
  }
  if (report.observations < MIN_OBSERVATIONS || report.people < MIN_PEOPLE || report.positives < MIN_POSITIVES) {
    return { state: priorState(), report: { ...report, reason: 'Not enough evidence yet. The shipped ranking stays in use.' } }
  }
  const cut = Math.floor(ordered.length * 0.8)
  const [older, newer] = [ordered.slice(0, cut), ordered.slice(cut)]
  const withoutFeatures = (items: Observation[]) => items.map(item => ({ ...item, features: item.features.map(() => 0) }))
  report.shippedLoss = logLoss(withoutFeatures(newer), fit(withoutFeatures(older)).mean)
  report.learnedLoss = logLoss(newer, fit(older).mean)
  report.accepted = report.learnedLoss < report.shippedLoss * 0.995
  return {
    state: report.accepted ? fit(ordered) : priorState(),
    report: {
      ...report,
      reason: report.accepted
        ? 'Predicts recent outcomes better than the shipped ranking.'
        : 'Did not beat the shipped ranking on recent outcomes, so it was not used.',
    },
  }
}

/** Members in the control group always get the shipped ranking. */
export const CONTROL_SHARE = 0.1
export const inControlGroup = (userId: string) => seededRandom(`ranker-control:${userId}`)() < CONTROL_SHARE

/** What a member did with one film they saw recommended. */
export interface Outcome {
  opened: boolean
  saved: boolean
  /** Their latest feedback on the pick, if any. */
  feedback: string | null
  /** Their own 1-100 rating, if they rated it after seeing it recommended. */
  rating: number | null
}

/**
 * Turn an outcome into a training label. Strong statements count fully, a tap
 * counts for less, and silence is only faint evidence against a film. "Watched"
 * says they had already seen it, which tells us nothing about the ranking.
 */
export function labelOutcome({ opened, saved, feedback, rating }: Outcome): Pick<Observation, 'label' | 'weight'> | null {
  if (rating !== null) {
    if (rating >= 70) return { label: 1, weight: 1 }
    if (rating <= 45) return { label: 0, weight: 1 }
  }
  if (feedback === 'liked' || feedback === 'watchlist' || saved) return { label: 1, weight: 1 }
  if (feedback === 'not_interested') return { label: 0, weight: 1 }
  if (feedback === 'dismissed') return { label: 0, weight: 0.5 }
  if (feedback === 'watched') return null
  if (opened) return { label: 1, weight: 0.3 }
  return { label: 0, weight: 0.15 }
}
