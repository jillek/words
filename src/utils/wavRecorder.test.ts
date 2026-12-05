import assert from 'node:assert/strict'
import test from 'node:test'
import { WavRecorder } from './wavRecorder.ts'

test('limits WAV recordings to six seconds and releases the microphone', async () => {
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const contextDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext')
  let stopped = false
  let closed = false
  const processor = {
    onaudioprocess: null as null | ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void),
    connect: () => {},
    disconnect: () => {},
  }
  const analyser = {
    fftSize: 0,
    disconnect: () => {},
    getByteTimeDomainData: (samples: Uint8Array) => samples.fill(128),
  }
  class FakeAudioContext {
    sampleRate = 48_000
    destination = {}
    async resume() {}
    async close() { closed = true }
    createMediaStreamSource() { return { connect: () => {} } }
    createScriptProcessor() { return processor }
    createAnalyser() { return analyser }
    createGain() { return { gain: { value: 1 }, connect: () => {} } }
  }

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => ({
      getTracks: () => [{ stop: () => { stopped = true } }],
    }) } },
  })
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: FakeAudioContext })
  try {
    const recorder = new WavRecorder()
    await recorder.start()
    assert.equal(recorder.getLevel(), 0)
    assert.ok(processor.onaudioprocess)
    processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(48_000 * 7) } })
    const wav = await recorder.stop(6_000)
    const header = new DataView(await wav.arrayBuffer())
    assert.equal(header.getUint32(24, true), 16_000)
    assert.equal(header.getUint32(40, true), 16_000 * 6 * 2)
    assert.equal(stopped, true)
    assert.equal(closed, true)
  } finally {
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor)
    else Reflect.deleteProperty(globalThis, 'navigator')
    if (contextDescriptor) Object.defineProperty(globalThis, 'AudioContext', contextDescriptor)
    else Reflect.deleteProperty(globalThis, 'AudioContext')
  }
})
