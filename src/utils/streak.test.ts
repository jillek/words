import assert from 'node:assert/strict'
import test from 'node:test'
import { getStreakStats, isDailyGoalMet, recordPronunciationScore, recordWordPracticed } from './streak.ts'

function useMemoryStorage(): () => void {
  const values = new Map<string, string>()
  const storage: Storage = {
    get length() { return values.size },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key) },
    setItem: (key, value) => { values.set(key, value) },
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: storage },
  })
  return () => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  }
}

test('daily goal counts distinct words and completes once per day', () => {
  const restore = useMemoryStorage()
  try {
    const today = new Date(2026, 11, 3, 12)
    assert.equal(recordWordPracticed('track:one', today).stats.wordsPracticedToday, 1)
    assert.equal(recordWordPracticed('track:one', today).goalJustCompleted, false)
    assert.equal(recordWordPracticed('track:two', today).stats.wordsPracticedToday, 2)
    const completion = recordWordPracticed('track:three', today)
    assert.equal(completion.goalJustCompleted, true)
    assert.equal(completion.stats.currentStreak, 1)
    assert.equal(isDailyGoalMet(today), true)
    assert.equal(recordWordPracticed('track:four', today).goalJustCompleted, false)
  } finally {
    restore()
  }
})

test('consecutive goal completions extend the streak and missed days reset it', () => {
  const restore = useMemoryStorage()
  try {
    const firstDay = new Date(2026, 11, 1, 12)
    for (const word of ['one', 'two', 'three']) recordWordPracticed(word, firstDay)

    const nextDay = new Date(2026, 11, 2, 12)
    for (const word of ['one', 'two', 'three']) recordWordPracticed(word, nextDay)
    assert.equal(getStreakStats(nextDay).currentStreak, 2)

    const afterMissedDay = new Date(2026, 11, 4, 12)
    assert.equal(getStreakStats(afterMissedDay).currentStreak, 0)
    for (const word of ['one', 'two', 'three']) recordWordPracticed(word, afterMissedDay)
    assert.equal(getStreakStats(afterMissedDay).currentStreak, 1)
  } finally {
    restore()
  }
})

test('daily accuracy average only includes scores recorded today', () => {
  const restore = useMemoryStorage()
  try {
    const today = new Date(2026, 11, 3, 12)
    recordPronunciationScore(80, today)
    recordPronunciationScore(100, today)
    assert.equal(getStreakStats(today).accuracyAverageToday, 90)
    assert.equal(getStreakStats(new Date(2026, 11, 4, 12)).accuracyAverageToday, null)
  } finally {
    restore()
  }
})
