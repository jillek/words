import assert from 'node:assert/strict'
import test from 'node:test'
import { assessPronunciation, azureLocaleForLanguage } from './azureSpeech.ts'

test('maps track languages to Azure Speech locales', () => {
  assert.equal(azureLocaleForLanguage('nl-NL'), 'nl-NL')
  assert.equal(azureLocaleForLanguage('zh-CN'), 'zh-CN')
  assert.equal(azureLocaleForLanguage('zh-HK'), 'zh-HK')
  assert.equal(azureLocaleForLanguage('en-US'), 'en-US')
})

test('posts the WAV and active reference text to the assessment endpoint', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), '/api/assess')
    assert.equal(init?.method, 'POST')
    const formData = await new Request('https://app.example/api/assess', init).formData()
    assert.equal(formData.get('referenceText'), 'Ik aai de poes.')
    assert.equal(formData.get('locale'), 'nl-NL')
    const audio = formData.get('audio')
    assert.ok(audio instanceof File)
    assert.equal(audio.name, 'recording.wav')
    assert.match(audio.type, /^audio\//u)
    return Response.json({
      recognitionStatus: 'Success',
      recognizedText: 'Ik aai de poes.',
      accuracyScore: 91,
      fluencyScore: 90,
      completenessScore: 100,
      pronScore: 93,
      words: [{
        word: 'aai',
        accuracyScore: 88,
        errorType: 'None',
        syllables: [{ syllable: 'aai', accuracyScore: 88, errorType: 'None' }],
      }],
    })
  }

  try {
    const result = await assessPronunciation(
      new Blob(['wav bytes'], { type: 'audio/wav' }),
      'Ik aai de poes.',
      'nl-NL',
    )
    assert.equal(result.accuracyScore, 91)
    assert.equal(result.words[0]?.syllables[0]?.accuracyScore, 88)
  } finally {
    globalThis.fetch = originalFetch
  }
})
