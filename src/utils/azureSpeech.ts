import type { Language } from '../types/curriculum'
import { apiUrl } from './api'

export interface AzureAssessmentWord {
  word: string
  accuracyScore: number
  errorType: string
  syllables: {
    syllable: string
    accuracyScore: number
    errorType: string
  }[]
}

export interface AzureAssessmentResult {
  recognitionStatus: string
  recognizedText: string
  accuracyScore: number
  fluencyScore: number
  completenessScore: number
  pronScore: number
  words: AzureAssessmentWord[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseAssessmentWord(value: unknown): AzureAssessmentWord {
  if (
    !isRecord(value) ||
    typeof value.word !== 'string' ||
    typeof value.accuracyScore !== 'number' ||
    typeof value.errorType !== 'string' ||
    !Array.isArray(value.syllables)
  ) {
    throw new Error('Pronunciation assessment returned an invalid word result.')
  }
  const syllables = value.syllables.map((syllable) => {
    if (
      !isRecord(syllable) ||
      typeof syllable.syllable !== 'string' ||
      typeof syllable.accuracyScore !== 'number' ||
      typeof syllable.errorType !== 'string'
    ) {
      throw new Error('Pronunciation assessment returned an invalid syllable result.')
    }
    return {
      syllable: syllable.syllable,
      accuracyScore: syllable.accuracyScore,
      errorType: syllable.errorType,
    }
  })
  return {
    word: value.word,
    accuracyScore: value.accuracyScore,
    errorType: value.errorType,
    syllables,
  }
}

function parseAssessmentResult(value: unknown): AzureAssessmentResult {
  if (
    !isRecord(value) ||
    typeof value.recognitionStatus !== 'string' ||
    typeof value.recognizedText !== 'string' ||
    typeof value.accuracyScore !== 'number' ||
    typeof value.fluencyScore !== 'number' ||
    typeof value.completenessScore !== 'number' ||
    typeof value.pronScore !== 'number' ||
    !Array.isArray(value.words)
  ) {
    throw new Error('Pronunciation assessment returned an invalid response.')
  }
  return {
    recognitionStatus: value.recognitionStatus,
    recognizedText: value.recognizedText,
    accuracyScore: value.accuracyScore,
    fluencyScore: value.fluencyScore,
    completenessScore: value.completenessScore,
    pronScore: value.pronScore,
    words: value.words.map(parseAssessmentWord),
  }
}

function errorMessage(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined
  return typeof value.error === 'string' ? value.error : undefined
}

function quotaExceeded(value: unknown): boolean {
  return isRecord(value) && value.quotaExceeded === true
}

export class AssessmentRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly quotaExceeded: boolean,
  ) {
    super(message)
    this.name = 'AssessmentRequestError'
  }
}

export function azureLocaleForLanguage(language: Language): string {
  switch (language) {
    case 'nl-NL': return 'nl-NL'
    case 'zh-HK': return 'zh-HK'
    case 'zh-CN': return 'zh-CN'
    case 'en-US': return 'en-US'
  }
}

export async function assessPronunciation(
  audio: Blob,
  referenceText: string,
  locale: string,
): Promise<AzureAssessmentResult> {
  const formData = new FormData()
  formData.append('audio', audio, 'recording.wav')
  formData.append('referenceText', referenceText)
  formData.append('locale', locale)

  const response = await fetch(apiUrl('/api/assess'), { method: 'POST', body: formData })
  const responseBody: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = response.status === 503 && quotaExceeded(responseBody)
      ? 'Monthly pronunciation-check limit reached. You can still listen to words and sentences.'
      : errorMessage(responseBody) ?? `Pronunciation assessment failed (${response.status}).`
    throw new AssessmentRequestError(message, response.status, quotaExceeded(responseBody))
  }
  return parseAssessmentResult(responseBody)
}
