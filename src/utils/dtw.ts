import type { PitchContour } from '../pitch'

export const MAX_TONE_ERROR_SEMITONES = 5
export const MATCH_TOLERANCE_SEMITONES = 2.5

export interface DtwPathStep {
  referenceIndex: number
  learnerIndex: number
  distance: number
}

export interface DtwAlignment {
  score: number
  averageDistance: number
  path: DtwPathStep[]
}

export interface ToneComparison extends DtwAlignment {
  learnerErrors: (number | null)[]
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!
}

function normalizeSequence(values: number[]): number[] {
  const finiteValues = values.filter(Number.isFinite)
  if (finiteValues.length === 0) return []
  const center = median(finiteValues)
  return finiteValues.map((value) => value - center)
}

export function computeDtwAlignment(reference: number[], learner: number[]): DtwAlignment {
  const normalizedReference = normalizeSequence(reference)
  const normalizedLearner = normalizeSequence(learner)
  const n = normalizedReference.length
  const m = normalizedLearner.length
  if (n === 0 || m === 0) return { score: 0, averageDistance: Infinity, path: [] }

  const columns = m + 1
  const costs = new Float64Array((n + 1) * columns)
  costs.fill(Infinity)
  costs[0] = 0
  const previous = new Uint8Array((n + 1) * columns)
  const window = Math.max(Math.abs(n - m), Math.ceil(Math.max(n, m) * 0.2), 1)

  for (let i = 1; i <= n; i += 1) {
    const center = Math.round(((i - 1) * Math.max(m - 1, 0)) / Math.max(n - 1, 1)) + 1
    const start = Math.max(1, center - window)
    const end = Math.min(m, center + window)
    for (let j = start; j <= end; j += 1) {
      const index = i * columns + j
      const diagonal = costs[(i - 1) * columns + j - 1]!
      const up = costs[(i - 1) * columns + j]!
      const left = costs[i * columns + j - 1]!
      let best = diagonal
      let direction = 1
      if (up < best) {
        best = up
        direction = 2
      }
      if (left < best) {
        best = left
        direction = 3
      }
      costs[index] = best + Math.abs(normalizedReference[i - 1]! - normalizedLearner[j - 1]!)
      previous[index] = direction
    }
  }

  const path: DtwPathStep[] = []
  let i = n
  let j = m
  while (i > 0 && j > 0) {
    const index = i * columns + j
    path.push({
      referenceIndex: i - 1,
      learnerIndex: j - 1,
      distance: Math.abs(normalizedReference[i - 1]! - normalizedLearner[j - 1]!),
    })
    const direction = previous[index]
    if (direction === 1) {
      i -= 1
      j -= 1
    } else if (direction === 2) {
      i -= 1
    } else if (direction === 3) {
      j -= 1
    } else {
      return { score: 0, averageDistance: Infinity, path: [] }
    }
  }
  if (i !== 0 || j !== 0) return { score: 0, averageDistance: Infinity, path: [] }

  path.reverse()
  const averageDistance = path.reduce((total, step) => total + step.distance, 0) / path.length
  const score = Math.round(Math.max(0, 1 - averageDistance / MAX_TONE_ERROR_SEMITONES) * 100)
  return { score, averageDistance, path }
}

export function computeDtwSimilarity(reference: number[], learner: number[]): number {
  return computeDtwAlignment(reference, learner).score
}

export function comparePitchContours(reference: PitchContour, learner: PitchContour): ToneComparison {
  const referenceIndexes: number[] = []
  const learnerIndexes: number[] = []
  const referenceValues: number[] = []
  const learnerValues: number[] = []

  reference.points.forEach((point, index) => {
    if (!point) return
    referenceIndexes.push(index)
    referenceValues.push(point.semitones)
  })
  learner.points.forEach((point, index) => {
    if (!point) return
    learnerIndexes.push(index)
    learnerValues.push(point.semitones)
  })

  const alignment = computeDtwAlignment(referenceValues, learnerValues)
  const learnerErrors: (number | null)[] = Array.from({ length: learner.points.length }, () => null)
  const distances = new Map<number, number[]>()
  for (const step of alignment.path) {
    const learnerIndex = learnerIndexes[step.learnerIndex]
    if (learnerIndex === undefined || referenceIndexes[step.referenceIndex] === undefined) continue
    const values = distances.get(learnerIndex) ?? []
    values.push(step.distance)
    distances.set(learnerIndex, values)
  }
  for (const [index, values] of distances) {
    learnerErrors[index] = values.reduce((total, value) => total + value, 0) / values.length
  }

  return { ...alignment, learnerErrors }
}
