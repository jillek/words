import assert from 'node:assert/strict'
import test from 'node:test'
import { comparePitchContours, computeDtwAlignment, computeDtwSimilarity } from './dtw.ts'

test('DTW is invariant to pitch-register shifts', () => {
  assert.equal(computeDtwSimilarity([-4, -2, 0, 2, 4], [6, 8, 10, 12, 14]), 100)
})

test('DTW scores dissimilar contours below matching contours', () => {
  const match = computeDtwSimilarity([-4, -2, 0, 2, 4], [-4, -2, 0, 2, 4])
  const mismatch = computeDtwSimilarity([-4, -2, 0, 2, 4], [4, 2, 0, -2, -4])
  assert.equal(match, 100)
  assert.ok(mismatch < match)
})

test('DTW handles empty and non-finite sequences without invalid scores', () => {
  assert.equal(computeDtwAlignment([], [1]).score, 0)
  assert.equal(computeDtwSimilarity([Number.NaN, Number.POSITIVE_INFINITY], [1]), 0)
})

test('contour comparison maps alignment errors back to learner frames', () => {
  const result = comparePitchContours(
    { reliable: true, points: [{ time: 0, semitones: -2 }, { time: 1, semitones: 2 }] },
    { reliable: true, points: [null, { time: 0.5, semitones: -1 }, { time: 1, semitones: 1 }] },
  )
  assert.equal(result.learnerErrors.length, 3)
  assert.equal(result.learnerErrors[0], null)
  assert.ok(result.learnerErrors[1] !== null)
  assert.ok(result.learnerErrors[2] !== null)
})
