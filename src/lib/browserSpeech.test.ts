import assert from 'node:assert/strict'
import test from 'node:test'
import { BrowserSpeechError, loadVoices, pickVoice, speak } from './browserSpeech'

const voice = (lang: string) => ({ lang, name: lang, localService: true }) as SpeechSynthesisVoice

test('selects only compatible voices for each teacher language', () => {
  assert.equal(pickVoice([voice('en-US')], 'nl-NL'), null)
  assert.equal(pickVoice([voice('en-US'), voice('nl-BE')], 'nl-NL')?.lang, 'nl-BE')
  assert.equal(pickVoice([voice('zh-CN')], 'zh-HK'), null)
  assert.equal(pickVoice([voice('zh-TW'), voice('yue-HK')], 'zh-HK')?.lang, 'yue-HK')
  assert.equal(pickVoice([voice('zh-TW')], 'zh-CN'), null)
})

test('speech uses cached voices synchronously, updates on voiceschanged, and never speaks without a match', async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const originalUtterance = Object.getOwnPropertyDescriptor(globalThis, 'SpeechSynthesisUtterance')
  const synth = new EventTarget()
  let voices = [voice('nl-BE')]
  let calls = 0
  const spokenVoices: (SpeechSynthesisVoice | null)[] = []
  Object.assign(synth, {
    getVoices: () => voices,
    speaking: false,
    pending: false,
    cancel: () => {},
    speak: (utterance: SpeechSynthesisUtterance) => {
      calls++
      spokenVoices.push(utterance.voice)
      utterance.onend?.(new Event('end') as SpeechSynthesisEvent)
    },
  })
  class Utterance {
    voice: SpeechSynthesisVoice | null = null
    lang = ''
    rate = 1
    onend: ((event: SpeechSynthesisEvent) => void) | null = null
    onerror: ((event: SpeechSynthesisErrorEvent) => void) | null = null
    constructor(readonly text: string) {}
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { speechSynthesis: synth } })
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', { configurable: true, value: Utterance })
  try {
    await loadVoices()
    const playing = speak('Hallo', 'nl-NL')
    assert.equal(calls, 1)
    assert.equal(spokenVoices.at(-1)?.lang, 'nl-BE')
    await playing

    voices = [voice('en-US')]
    synth.dispatchEvent(new Event('voiceschanged'))
    await assert.rejects(speak('Hallo', 'nl-NL'), (error: unknown) =>
      error instanceof BrowserSpeechError && error.code === 'voice-unavailable')
    assert.equal(calls, 1)

    voices = []
    synth.dispatchEvent(new Event('voiceschanged'))
    const waiting = speak('Hallo', 'nl-NL')
    assert.equal(calls, 1)
    voices = [voice('nl-NL')]
    synth.dispatchEvent(new Event('voiceschanged'))
    await waiting
    assert.equal(calls, 2)
    assert.equal(spokenVoices.at(-1)?.lang, 'nl-NL')
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    if (originalUtterance) Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', originalUtterance)
    else Reflect.deleteProperty(globalThis, 'SpeechSynthesisUtterance')
  }
})
