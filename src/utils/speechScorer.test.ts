import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateLevenshteinSimilarity, startSpeechScoring } from './speechScorer.ts'

test('Levenshtein similarity ignores spacing and punctuation', () => {
  assert.equal(calculateLevenshteinSimilarity('你好，世界！', '你好 世界'), 100)
})

test('Levenshtein similarity handles substitutions and empty input', () => {
  assert.equal(calculateLevenshteinSimilarity('cat', 'cut'), 67)
  assert.equal(calculateLevenshteinSimilarity('word', ''), null)
})

test('speech scoring resolves to null when Web Speech is unavailable', async () => {
  const session = startSpeechScoring('woord', 'nl-NL')
  assert.equal(await session.result, null)
})
