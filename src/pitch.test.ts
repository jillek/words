import assert from 'node:assert/strict'
import test from 'node:test'
import { extractPitch } from './pitch.ts'

const sampleRate = 44100

test('detects a clear tone and normalizes its pitch', () => {
  const samples = Float32Array.from({ length: sampleRate }, (_, index) => 0.3 * Math.sin(2 * Math.PI * 220 * index / sampleRate))
  const result = extractPitch(samples, sampleRate)
  assert.equal(result.reliable, true)
  const points = result.points.filter((point) => point !== null)
  assert.ok(points.length > 10)
  assert.ok(points.every((point) => Math.abs(point.semitones) < 0.1))
})

test('keeps partial pitch points when there is not enough audio for a reliable score', () => {
  const samples = Float32Array.from({ length: 2500 }, (_, index) => 0.3 * Math.sin(2 * Math.PI * 220 * index / sampleRate))
  const result = extractPitch(samples, sampleRate)
  assert.equal(result.reliable, false)
  assert.ok(result.points.some((point) => point !== null))
})

test('accepts higher-pitched voices within the supported analysis range', () => {
  const samples = Float32Array.from({ length: sampleRate }, (_, index) => 0.3 * Math.sin(2 * Math.PI * 700 * index / sampleRate))
  const result = extractPitch(samples, sampleRate)
  assert.equal(result.reliable, true)
  assert.ok(result.points.some((point) => point !== null))
})

test('rejects silence', () => {
  assert.equal(extractPitch(new Float32Array(sampleRate), sampleRate).reliable, false)
})

test('rejects unpitched noise', () => {
  let seed = 42
  const samples = Float32Array.from({ length: sampleRate }, () => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return (seed / 0xffffffff - 0.5) * 0.5
  })
  assert.equal(extractPitch(samples, sampleRate).reliable, false)
})