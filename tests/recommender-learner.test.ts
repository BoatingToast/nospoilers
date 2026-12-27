import assert from 'node:assert/strict'
import test from 'node:test'
import type { Observation } from '../lib/recommender/learner'
import {
  correction, FEATURES, fit, inControlGroup, priorState, sampleWeights, seededRandom, trainRanker,
// @ts-expect-error explicit TypeScript extension is intentional for node:test
} from '../lib/recommender/learner.ts'

/** Members whose behaviour follows known weights, so recovery can be checked. */
function simulate(count: number, truth: number[], positionEffect = 0.6): Observation[] {
  const random = seededRandom('simulation')
  return Array.from({ length: count }, (_, index) => {
    const features = FEATURES.map(() => random() * 3 - 1.5)
    const position = Math.floor(random() * 12)
    const value = random() * 2 - 1
    const chance = 1 / (1 + Math.exp(-(value - 0.8 + correction([0, ...truth], features) - positionEffect * Math.log2(position + 1))))
    return { userId: `u${index % 60}`, shownAt: index, value, features, position, label: random() < chance ? 1 : 0, weight: 1 }
  })
}

const none = FEATURES.map(() => 0)
const zeroExcept = (index: number, value: number) => FEATURES.map((_, i) => (i === index ? value : 0))

test('with no evidence the shipped ranking is unchanged', () => {
  const { mean } = fit([])
  assert.ok(mean.every(value => Math.abs(value) < 1e-9))
  assert.equal(correction(priorState().mean, FEATURES.map(() => 3)), 0)
})

test('it recovers which signals members really respond to', () => {
  const { mean } = fit(simulate(4000, zeroExcept(1, 0.5)))
  assert.ok(Math.abs(mean[2] - 0.5) < 0.15, `learned ${mean[2]}`)
  assert.ok(FEATURES.every((_, index) => index === 1 || Math.abs(mean[index + 1]) < 0.15))
})

test('the first slot does not make a film look better than it is', () => {
  const { mean } = fit(simulate(4000, none, 0.9))
  assert.ok(mean[mean.length - 1] > 0.6)
  assert.ok(Math.abs(correction(mean, FEATURES.map(() => 1))) < 0.35)
})

test('more evidence means less uncertainty', () => {
  const few = fit(simulate(100, none)).covariance[1][1]
  const many = fit(simulate(3000, none)).covariance[1][1]
  assert.ok(many < few && few < priorState().covariance[1][1])
})

test('thin evidence is never put in front of members', () => {
  const { report, state } = trainRanker(simulate(150, zeroExcept(0, 0.9)))
  assert.equal(report.accepted, false)
  assert.deepEqual(state, priorState())
})

test('a real improvement is accepted and noise is not', () => {
  assert.equal(trainRanker(simulate(3000, zeroExcept(1, 0.8))).report.accepted, true)
  assert.equal(trainRanker(simulate(3000, none)).report.accepted, false)
})

test('exploration is repeatable for one seed and centred on what is known', () => {
  const state = fit(simulate(800, zeroExcept(1, 0.5)))
  assert.deepEqual(sampleWeights(state, seededRandom('a')), sampleWeights(state, seededRandom('a')))
  const random = seededRandom('average')
  const samples = Array.from({ length: 4000 }, () => sampleWeights(state, random)[2])
  const average = samples.reduce((sum, value) => sum + value, 0) / samples.length
  assert.ok(Math.abs(average - state.mean[2]) < 0.02)
})

test('about one member in ten stays on the shipped ranking', () => {
  const share = Array.from({ length: 5000 }, (_, index) => inControlGroup(`member-${index}`)).filter(Boolean).length / 5000
  assert.ok(share > 0.08 && share < 0.12)
})
