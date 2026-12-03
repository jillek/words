import { PitchDetector } from 'pitchy'

export type PitchPoint = { time: number; semitones: number } | null

export type PitchContour = {
  points: PitchPoint[]
  reliable: boolean
}

const MIN_PITCH_HZ = 60
const MAX_PITCH_HZ = 1000

export function extractPitch(samples: Float32Array, sampleRate: number): PitchContour {
  const frameSize = 2048
  const hop = 512
  const detector = PitchDetector.forFloat32Array(frameSize)
  const frames: ({ time: number; pitch: number } | null)[] = []
  let audibleFrames = 0
  let clearFrames = 0

  for (let offset = 0; offset + frameSize <= samples.length; offset += hop) {
    const frame = samples.subarray(offset, offset + frameSize)
    let energy = 0
    for (const sample of frame) energy += sample * sample
    const rms = Math.sqrt(energy / frameSize)
    if (rms < 0.008) {
      frames.push(null)
      continue
    }
    audibleFrames += 1
    const [pitch, clarity] = detector.findPitch(frame, sampleRate)
    if (clarity < 0.85 || pitch < MIN_PITCH_HZ || pitch > MAX_PITCH_HZ) {
      frames.push(null)
      continue
    }
    clearFrames += 1
    frames.push({ time: offset / sampleRate, pitch })
  }

  const reliable = clearFrames >= 4 && clearFrames / Math.max(audibleFrames, 1) >= 0.45
  const voiced = frames.filter((frame): frame is { time: number; pitch: number } => frame !== null)
  if (voiced.length === 0) return { points: frames.map(() => null), reliable: false }
  const sorted = voiced.map((frame) => frame.pitch).sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]!
  const start = voiced[0]!.time
  const duration = Math.max(voiced[voiced.length - 1]!.time - start, hop / sampleRate)
  const points = frames.map((frame) => frame ? {
    time: (frame.time - start) / duration,
    semitones: 12 * Math.log2(frame.pitch / median),
  } : null)
  return { points, reliable }
}

export async function decodePitch(data: ArrayBuffer): Promise<PitchContour> {
  const context = new AudioContext()
  try {
    const buffer = await context.decodeAudioData(data)
    return extractPitch(buffer.getChannelData(0), buffer.sampleRate)
  } finally {
    await context.close()
  }
}