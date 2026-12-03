const storageKey = 'daily-practice-streak-v1'
const dailyTarget = 3

export interface StreakStats {
  currentStreak: number
  lastCompletedDate: string
  wordsPracticedToday: number
  dailyTarget: number
  accuracyAverageToday: number | null
}

interface StoredStreakState extends StreakStats {
  practiceDate: string
  practicedWordIdsToday: string[]
  pronunciationScoresToday: number[]
}

export interface PracticeRecordResult {
  stats: StreakStats
  goalJustCompleted: boolean
}

function localDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getYesterdayKey(date: Date): string {
  const yesterday = new Date(date)
  yesterday.setDate(yesterday.getDate() - 1)
  return localDateKey(yesterday)
}

function emptyState(today: string): StoredStreakState {
  return {
    currentStreak: 0,
    lastCompletedDate: '',
    wordsPracticedToday: 0,
    dailyTarget,
    accuracyAverageToday: null,
    practiceDate: today,
    practicedWordIdsToday: [],
    pronunciationScoresToday: [],
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function loadState(now: Date): StoredStreakState {
  const today = localDateKey(now)
  const fallback = emptyState(today)
  if (typeof window === 'undefined') return fallback

  try {
    const storedValue = window.localStorage.getItem(storageKey)
    if (!storedValue) return fallback
    const parsed: unknown = JSON.parse(storedValue)
    if (!isRecord(parsed)) return fallback

    const lastCompletedDate = typeof parsed.lastCompletedDate === 'string' ? parsed.lastCompletedDate : ''
    const practiceDate = typeof parsed.practiceDate === 'string' ? parsed.practiceDate : ''
    const newDay = practiceDate !== today
    const streakExpired = Boolean(lastCompletedDate) &&
      lastCompletedDate !== today &&
      lastCompletedDate !== getYesterdayKey(now)
    const practicedWordIdsToday = !newDay && Array.isArray(parsed.practicedWordIdsToday)
      ? parsed.practicedWordIdsToday.filter((id): id is string => typeof id === 'string')
      : []
    const pronunciationScoresToday = !newDay && Array.isArray(parsed.pronunciationScoresToday)
      ? parsed.pronunciationScoresToday.filter(
          (score): score is number => typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100,
        )
      : []

    return {
      currentStreak: streakExpired ? 0 : Math.max(0, Number(parsed.currentStreak) || 0),
      lastCompletedDate,
      wordsPracticedToday: practicedWordIdsToday.length,
      dailyTarget,
      accuracyAverageToday: pronunciationScoresToday.length
        ? pronunciationScoresToday.reduce((sum, score) => sum + score, 0) / pronunciationScoresToday.length
        : null,
      practiceDate: today,
      practicedWordIdsToday,
      pronunciationScoresToday,
    }
  } catch (error) {
    console.error('Could not read the saved practice streak.', error)
    return fallback
  }
}

function saveState(state: StoredStreakState): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state))
  } catch (error) {
    console.error('Could not save the practice streak.', error)
  }
}

function toStats(state: StoredStreakState): StreakStats {
  const accuracyAverageToday = state.pronunciationScoresToday.length
    ? state.pronunciationScoresToday.reduce((sum, score) => sum + score, 0) / state.pronunciationScoresToday.length
    : null
  return {
    currentStreak: state.currentStreak,
    lastCompletedDate: state.lastCompletedDate,
    wordsPracticedToday: state.wordsPracticedToday,
    dailyTarget: state.dailyTarget,
    accuracyAverageToday,
  }
}

export function getStreakStats(now = new Date()): StreakStats {
  const state = loadState(now)
  saveState(state)
  return toStats(state)
}

export function recordWordPracticed(wordId: string, now = new Date()): PracticeRecordResult {
  const state = loadState(now)
  const normalizedId = wordId.trim()
  if (!normalizedId || state.practicedWordIdsToday.includes(normalizedId)) {
    return { stats: toStats(state), goalJustCompleted: false }
  }

  state.practicedWordIdsToday.push(normalizedId)
  state.wordsPracticedToday = state.practicedWordIdsToday.length
  const today = localDateKey(now)
  const goalJustCompleted = state.wordsPracticedToday >= state.dailyTarget && state.lastCompletedDate !== today
  if (goalJustCompleted) {
    state.currentStreak = state.lastCompletedDate === getYesterdayKey(now) ? state.currentStreak + 1 : 1
    state.lastCompletedDate = today
  }

  saveState(state)
  return { stats: toStats(state), goalJustCompleted }
}

export function recordPronunciationScore(score: number, now = new Date()): StreakStats {
  const state = loadState(now)
  if (!Number.isFinite(score)) return toStats(state)
  state.pronunciationScoresToday.push(Math.max(0, Math.min(100, score)))
  saveState(state)
  return toStats(state)
}

export function isDailyGoalMet(now = new Date()): boolean {
  return getStreakStats(now).wordsPracticedToday >= dailyTarget
}
