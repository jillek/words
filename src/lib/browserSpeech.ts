export type SpeechLocale = 'zh-CN' | 'zh-HK' | 'nl-NL' | 'en-US' | (string & {})

export class BrowserSpeechError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

const ignoredErrors = new Set(['interrupted', 'canceled'])

const normalise = (lang: string) => lang.replace(/_/gu, '-').toLowerCase()

let voiceCache: SpeechSynthesisVoice[] = []
let voiceSynth: SpeechSynthesis | undefined

function updateVoices() {
  if (voiceSynth) voiceCache = voiceSynth.getVoices()
}

function initVoices(synth: SpeechSynthesis) {
  if (voiceSynth !== synth) {
    voiceSynth?.removeEventListener('voiceschanged', updateVoices)
    voiceSynth = synth
    voiceCache = synth.getVoices()
    synth.addEventListener('voiceschanged', updateVoices)
  }
}

if (typeof window !== 'undefined' && window.speechSynthesis) initVoices(window.speechSynthesis)

export function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
  if (!synth) return Promise.resolve([])
  initVoices(synth)
  updateVoices()
  if (voiceCache.length) return Promise.resolve(voiceCache)
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      synth.removeEventListener('voiceschanged', finish)
      updateVoices()
      resolve(voiceCache)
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
    else if (wanted === 'nl-nl' && lang === 'nl-be') value = 700
    else if (wanted === 'zh-hk' && base === 'yue') value = 700
    else if (wanted === 'zh-hk' && lang === 'zh-tw') value = 600
    else if (!['nl-nl', 'zh-cn', 'zh-hk'].includes(wanted) && base === prefix) value = 500
    else return -1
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
  initVoices(synth)
  const play = (voices: readonly SpeechSynthesisVoice[]) => {
    const voice = pickVoice(voices, locale)
    options.onVoice?.(voice)
    if (!voice) return Promise.reject(new BrowserSpeechError('voice-unavailable'))
    return new Promise<void>((resolve, reject) => {
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = voice.lang
      utterance.voice = voice
      utterance.rate = options.rate ?? 0.95
      utterance.onend = () => resolve()
      utterance.onerror = (event) => {
        if (ignoredErrors.has(event.error)) resolve()
        else reject(new BrowserSpeechError(event.error))
      }
      if (synth.speaking || synth.pending) synth.cancel()
      synth.speak(utterance)
    })
  }
  return voiceCache.length ? play(voiceCache) : loadVoices(1500).then(play)
}
