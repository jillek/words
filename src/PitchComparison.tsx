import { useEffect, useState } from 'react'
import { decodePitch, type PitchContour, type PitchPoint } from './pitch'

type Comparison = { teacher: PitchContour; learner: PitchContour }

function contourPath(points: PitchPoint[], limit: number): string {
  let drawing = false
  return points.map((point) => {
    if (!point) {
      drawing = false
      return ''
    }
    const x = 20 + point.time * 260
    const y = 75 - Math.max(-limit, Math.min(limit, point.semitones)) / limit * 56
    const command = drawing ? 'L' : 'M'
    drawing = true
    return `${command}${x.toFixed(1)} ${y.toFixed(1)}`
  }).join(' ')
}

export default function PitchComparison({ referenceUrl, recording }: { referenceUrl: string; recording: Blob | null }) {
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (!recording) {
      setComparison(null)
      setStatus('')
      return
    }
    const controller = new AbortController()
    let active = true
    setComparison(null)
    setStatus('Analyzing pitch…')
    async function analyze() {
      try {
        const response = await fetch(referenceUrl, { signal: controller.signal })
        if (!response.ok || !(response.headers.get('content-type') || '').toLowerCase().startsWith('audio/')) {
          if (active) setStatus('Reference audio is not available yet. Generate the matching practice clip first.')
          return
        }
        const [teacher, learner] = await Promise.all([
          response.arrayBuffer().then(decodePitch),
          recording!.arrayBuffer().then(decodePitch),
        ])
        if (!active) return
        if (!learner.reliable) {
          setStatus('Not enough clear pitch detected. The recording may be too quiet or noisy; try again in a quieter place.')
        } else if (!teacher.reliable) {
          setStatus('The reference audio does not contain enough clear pitch to compare.')
        } else {
          setComparison({ teacher, learner })
          setStatus('')
        }
      } catch {
        if (active) setStatus('Pitch analysis could not decode this audio in your browser.')
      }
    }
    void analyze()
    return () => { active = false; controller.abort() }
  }, [referenceUrl, recording])

  const points = comparison ? [...comparison.teacher.points, ...comparison.learner.points].filter((point): point is NonNullable<PitchPoint> => point !== null) : []
  const limit = Math.max(6, ...points.map((point) => Math.abs(point.semitones)))
  return (
    <section className="pitch-comparison" aria-label="Pitch comparison beta">
      <div className="pitch-heading"><strong>Pitch comparison</strong><span>Beta</span></div>
      {!recording && <p className="pitch-status">Record yourself to compare pitch.</p>}
      {status && <p className="pitch-status" role="status">{status}</p>}
      {comparison && <>
        <div className="pitch-legend"><span><i className="teacher-key" /> Reference</span><span><i className="learner-key" /> You</span></div>
        <svg className="pitch-chart" viewBox="0 0 300 150" role="img" aria-label="Reference and your relative pitch contours over normalized time">
          <line x1="20" y1="75" x2="280" y2="75" stroke="#dce6dd" strokeDasharray="4 4" />
          <path d={contourPath(comparison.teacher.points, limit)} fill="none" stroke="#35775b" strokeWidth="2.5" />
          <path d={contourPath(comparison.learner.points, limit)} fill="none" stroke="#d9895f" strokeWidth="2.5" />
        </svg>
        <p className="pitch-note">Relative pitch; timing is stretched to compare shape. Not a pronunciation score.</p>
      </>}
    </section>
  )
}