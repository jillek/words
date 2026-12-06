export type SpeechLocale = 'zh-CN' | 'zh-HK' | 'nl-NL' | 'en-US' | (string & {})

export class BrowserSpeechError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

const ignoredErrors = new Set(['interrupted', 'canceled'])
const rejectedErrors = new Set(['not-allowed', 'synthesis-unavailable', 'language-unavailable', 'voice-unavailable', 'synthesis-failed'])

const normalise = (lang: string) => lang.replace(/_/gu, '-').toLowerCase()

export function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
  if (!synth) return Promise.resolve([])
  const now = synth.getVoices()
  if (now.length) return Promise.resolve(now)
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      synth.removeEventListener('voiceschanged', finish)
      resolve(synth.getVoices())
    }
    const timer = setTimeout(finish, timeoutMs)
    synth.addEventListener('voiceschanged', finish)
  })
}

export function pickVoice(voices: readonly SpeechSynthesisVoice[], locale: SpeechLocale): SpeechSynthesisVoice | null {
  const wanted = normalise(locale)
  const prefix = wanted.split('-')[0]!
  const score = (voice: SpeechSynthesisVoice) => {
    const lang = normalise(voice.lang)
    const base = lang.split('-')[0]
    let value = 0
    if (lang === wanted) value = 1000
    else if (wanted === 'zh-hk' && (lang === 'yue-hk' || base === 'yue')) value = 700
    else if (base === prefix) {
      value = 500
      if (wanted === 'zh-hk') value += lang === 'zh-tw' ? 100 : 0
    } else return -1
    if (voice.localService) value += 5
    if (/enhanced|premium/iu.test(voice.name)) value += 10
    return value
  }
  let best: SpeechSynthesisVoice | null = null
  let bestScore = -1
  for (const voice of voices) {
    const value = score(voice)
    if (value > bestScore) { best = voice; bestScore = value }
  }
  return best
}

export function speak(
  text: string, locale: SpeechLocale,
  options: { rate?: number; onVoice?: (voice: SpeechSynthesisVoice | null) => void } = {},
): Promise<void> {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return Promise.reject(new BrowserSpeechError('unsupported'))
  const voice = pickVoice(synth.getVoices(), locale)
  options.onVoice?.(voice)
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = locale
  if (voice) utterance.voice = voice
  utterance.rate = options.rate ?? 0.95
  return new Promise((resolve, reject) => {
    utterance.onend = () => resolve()
    utterance.onerror = (event) => {
      if (ignoredErrors.has(event.error)) resolve()
      else if (rejectedErrors.has(event.error)) reject(new BrowserSpeechError(event.error))
      else resolve()
    }
    // iOS reports an immediate cancel()+speak() as "interrupted", so only cancel when needed and defer the speak.
    if (synth.speaking || synth.pending) synth.cancel()
    setTimeout(() => synth.speak(utterance), 0)
  })
}
