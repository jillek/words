import type { Language } from '../types/curriculum'

export interface SpeechScoreResult {
  transcript: string
  score: number
}

export interface SpeechScoringSession {
  result: Promise<SpeechScoreResult | null>
  stop: () => void
}

interface RecognitionAlternative {
  transcript: string
}

interface RecognitionResult extends ArrayLike<RecognitionAlternative> {}

interface RecognitionResultEvent {
  results: ArrayLike<RecognitionResult>
}

interface RecognitionInstance {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: RecognitionResultEvent) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

interface RecognitionConstructor {
  new (): RecognitionInstance
}

type RecognitionWindow = Window & {
  SpeechRecognition?: RecognitionConstructor
  webkitSpeechRecognition?: RecognitionConstructor
}

function normalizeText(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{S}\s]/gu, '')
}

export function calculateLevenshteinSimilarity(expected: string, actual: string): number | null {
  const left = [...normalizeText(expected)]
  const right = [...normalizeText(actual)]
  if (left.length === 0 || right.length === 0) return null

  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row]
    for (let column = 1; column <= right.length; column += 1) {
      const substitutionCost = left[row - 1] === right[column - 1] ? 0 : 1
      current[column] = Math.min(
        previous[column]! + 1,
        current[column - 1]! + 1,
        previous[column - 1]! + substitutionCost,
      )
    }
    previous = current
  }

  const distance = previous[right.length]!
  return Math.round((1 - distance / Math.max(left.length, right.length)) * 100)
}

export function startSpeechScoring(expected: string, lang: Language): SpeechScoringSession {
  let resolveResult!: (result: SpeechScoreResult | null) => void
  const result = new Promise<SpeechScoreResult | null>((resolve) => {
    resolveResult = resolve
  })
  let recognition: RecognitionInstance | null = null
  let settled = false
  let stopTimeout: ReturnType<typeof setTimeout> | null = null

  const finish = (value: SpeechScoreResult | null) => {
    if (settled) return
    settled = true
    if (stopTimeout !== null) clearTimeout(stopTimeout)
    resolveResult(value)
  }

  if (typeof window === 'undefined') {
    finish(null)
    return { result, stop: () => {} }
  }

  const speechWindow = window as RecognitionWindow
  const Constructor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
  if (!Constructor) {
    finish(null)
    return { result, stop: () => {} }
  }

  try {
    recognition = new Constructor()
    recognition.lang = lang
    recognition.interimResults = false
    recognition.maxAlternatives = 1
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim()
      const score = transcript ? calculateLevenshteinSimilarity(expected, transcript) : null
      finish(transcript && score !== null ? { transcript, score } : null)
    }
    recognition.onerror = () => finish(null)
    recognition.onend = () => finish(null)
    recognition.start()
  } catch {
    finish(null)
  }

  return {
    result,
    stop: () => {
      if (settled || !recognition) return
      try {
        recognition.stop()
        stopTimeout = setTimeout(() => finish(null), 3000)
      } catch {
        finish(null)
      }
    },
  }
}
