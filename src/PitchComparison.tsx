import { useEffect, useRef, useState } from 'react'
import { decodePitch, type PitchContour, type PitchPoint } from './pitch'
import { comparePitchContours, MATCH_TOLERANCE_SEMITONES, type ToneComparison } from './utils/dtw'
import type { SpeechScoreResult } from './utils/speechScorer'

type Comparison = { teacher: PitchContour | null; learner: PitchContour | null; tone: ToneComparison | null }
type AnalysisState =
  | 'idle'
  | 'analyzing'
  | 'learner-unreliable'
  | 'learner-error'
  | 'reference-unavailable'
  | 'reference-unreliable'
  | 'reference-error'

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

function contourMarkers(points: PitchPoint[], limit: number, color: string) {
  const validPoints = points.filter((point): point is NonNullable<PitchPoint> => point !== null)
  if (validPoints.length >= 4) return null
  return validPoints.map((point, index) => {
    const x = 20 + point.time * 260
    const y = 75 - Math.max(-limit, Math.min(limit, point.semitones)) / limit * 56
    return <circle key={`${color}:${index}`} cx={x} cy={y} r="2.5" fill={color} />
  })
}

function matchingContourPath(points: PitchPoint[], errors: (number | null)[], limit: number): string {
  let drawing = false
  return points.map((point, index) => {
    if (!point || errors[index] === null || errors[index] === undefined || errors[index]! > MATCH_TOLERANCE_SEMITONES) {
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

type PitchComparisonProps = {
  referenceUrl: string
  recording: Blob | null
  speechScore: SpeechScoreResult | null
  speechReady: boolean
  category: 'toddler' | 'adult'
  onScore?: ((score: number) => void) | undefined
}

function describeScore(score: number): string {
  if (score >= 85) return 'Strong'
  if (score >= 65) return 'Getting there'
  return 'Keep practicing'
}

function toddlerFeedback(score: number): string {
  if (score >= 85) return 'Wonderful speaking!'
  if (score >= 65) return 'Nice work! Keep going!'
  return 'Let’s practice once more!'
}

function toneStatusLabel(state: AnalysisState): string {
  switch (state) {
    case 'analyzing': return 'Analyzing'
    case 'learner-unreliable': return 'Insufficient pitch'
    case 'learner-error': return 'Unavailable'
    case 'reference-unavailable': return 'No reference'
    case 'reference-unreliable': return 'Reference unclear'
    case 'reference-error': return 'Reference error'
    default: return 'Not scored'
  }
}

export default function PitchComparison({ referenceUrl, recording, speechScore, speechReady, category, onScore }: PitchComparisonProps) {
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [status, setStatus] = useState('')
  const [analysisState, setAnalysisState] = useState<AnalysisState>('idle')
  const reportedRecordingRef = useRef<Blob | null>(null)

  useEffect(() => {
    if (!recording) {
      setComparison(null)
      setStatus('')
      setAnalysisState('idle')
      return
    }
    const controller = new AbortController()
    let active = true
    const capturedRecording = recording
    setComparison(null)
    setStatus('Analyzing pitch…')
    setAnalysisState('analyzing')
    async function analyze() {
      let learner: PitchContour | null = null
      let learnerError = false
      try {
        learner = await capturedRecording.arrayBuffer().then(decodePitch)
      } catch {
        learnerError = true
      }
      if (!active) return

      let teacher: PitchContour | null = null
      let referenceState: AnalysisState = 'reference-unavailable'
      if (referenceUrl) {
        try {
          const response = await fetch(referenceUrl, { signal: controller.signal })
          if (response.ok && (response.headers.get('content-type') || '').toLowerCase().startsWith('audio/')) {
            teacher = await response.arrayBuffer().then(decodePitch)
          }
        } catch {
          if (controller.signal.aborted) return
          referenceState = 'reference-error'
        }
      }
      if (!active) return

      const tone = teacher?.reliable && learner?.reliable
        ? comparePitchContours(teacher, learner)
        : null
      setComparison({
        teacher: teacher?.points.some((point) => point !== null) ? teacher : null,
        learner: learner?.points.some((point) => point !== null) ? learner : null,
        tone,
      })

      if (learnerError || !learner) {
        setStatus('Pitch analysis could not decode your recording in this browser.')
        setAnalysisState('learner-error')
      } else if (!learner.reliable) {
        setStatus('Not enough clear pitch detected. The recording may be too quiet or noisy; try again in a quieter place.')
        setAnalysisState('learner-unreliable')
      } else if (!teacher) {
        setStatus(referenceState === 'reference-error'
          ? 'The reference audio could not be loaded.'
          : 'Reference audio is not available for this practice mode.')
        setAnalysisState(referenceState)
      } else if (!teacher.reliable) {
        setStatus('The reference audio does not contain enough clear pitch to compare.')
        setAnalysisState('reference-unreliable')
      } else {
        setStatus('')
        setAnalysisState('idle')
      }
    }
    void analyze()
    return () => { active = false; controller.abort() }
  }, [referenceUrl, recording])

  const teacherPoints = comparison?.teacher?.points ?? []
  const learnerPoints = comparison?.learner?.points ?? []
  const hasTeacherPoints = teacherPoints.some((point) => point !== null)
  const hasLearnerPoints = learnerPoints.some((point) => point !== null)
  const showChart = hasTeacherPoints || hasLearnerPoints
  const points = [...teacherPoints, ...learnerPoints].filter((point): point is NonNullable<PitchPoint> => point !== null)
  const limit = Math.max(6, ...points.map((point) => Math.abs(point.semitones)))
  const toneScore = comparison?.tone?.score ?? null
  const availableScores = [toneScore, speechScore?.score ?? null].filter((score): score is number => score !== null)
  const overallScore = availableScores.length
    ? Math.round(availableScores.reduce((total, score) => total + score, 0) / availableScores.length)
    : null
  const starCount = overallScore === null ? 0 : overallScore >= 85 ? 3 : overallScore >= 65 ? 2 : 1
  const waitingForScore = analysisState === 'analyzing' || !speechReady
  const scoreUnavailableText = waitingForScore
    ? 'Analyzing your try…'
    : analysisState === 'learner-unreliable'
      ? 'Try again in a quiet place so we can hear your voice.'
      : 'No score available for this recording.'

  useEffect(() => {
    if (!recording || !speechReady || analysisState === 'analyzing' || overallScore === null) return
    if (reportedRecordingRef.current === recording) return
    reportedRecordingRef.current = recording
    onScore?.(overallScore)
  }, [analysisState, onScore, overallScore, recording, speechReady])

  return (
    <section className="pitch-comparison" aria-label="Pronunciation scoring">
      <div className="pitch-heading"><strong>Pronunciation score</strong><span>Beta</span></div>
      {!recording && <p className="pitch-status">Record yourself to see your pronunciation score.</p>}
      {status && <p className="pitch-status" role="status">{status}</p>}
      {recording && <div className={`score-card ${category === 'toddler' ? 'score-card--toddler' : ''}`} aria-live="polite">
        <div className="score-overall">
          <span className="score-label">Overall score</span>
          {category === 'toddler' ? (
            <>
              <span className="score-stars" aria-label={overallScore === null ? 'No rating yet' : `${starCount} out of 3 stars`}>
                {'★'.repeat(starCount)}{'☆'.repeat(3 - starCount)}
              </span>
              <strong className="score-feedback">{overallScore === null ? scoreUnavailableText : toddlerFeedback(overallScore)}</strong>
            </>
          ) : (
            <>
              <strong className="score-number">{overallScore === null ? '—' : `${overallScore}%`}</strong>
              <span className="score-badge">{overallScore === null ? (waitingForScore ? 'Analyzing' : 'Unavailable') : overallScore >= 85 ? 'Excellent' : overallScore >= 65 ? 'Good' : 'Keep Practicing'}</span>
            </>
          )}
        </div>
        <div className="score-breakdown">
          <span className="score-chip">
            Tone contour
            <strong>{toneScore === null ? toneStatusLabel(analysisState) : category === 'toddler' ? describeScore(toneScore) : `${toneScore}%`}</strong>
          </span>
          <span className="score-chip">
            Speech clarity
            <strong>{speechScore ? (category === 'toddler' ? describeScore(speechScore.score) : `${speechScore.score}%`) : speechReady ? 'Unavailable' : 'Listening'}</strong>
          </span>
        </div>
      </div>}
      {showChart && <>
        <div className="pitch-legend">
          {hasTeacherPoints && <span><i className="teacher-key" /> Reference</span>}
          {hasLearnerPoints && <span><i className="learner-key" /> You</span>}
          {comparison?.tone && <span><i className="matched-key" /> Matched</span>}
        </div>
        <svg className="pitch-chart" viewBox="0 0 300 150" role="img" aria-label="Available reference and learner relative pitch contours over normalized time">
          <line x1="20" y1="75" x2="280" y2="75" stroke="#dce6dd" strokeDasharray="4 4" />
          {hasTeacherPoints && <>
            <path d={contourPath(teacherPoints, limit)} fill="none" stroke="#35775b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            {contourMarkers(teacherPoints, limit, '#35775b')}
          </>}
          {hasLearnerPoints && <>
            <path d={contourPath(learnerPoints, limit)} fill="none" stroke="#d9895f" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            {contourMarkers(learnerPoints, limit, '#d9895f')}
          </>}
          {comparison?.tone && <path d={matchingContourPath(learnerPoints, comparison.tone.learnerErrors, limit)} className="pitch-match-glow" fill="none" stroke="#46a978" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
        <p className="pitch-note">{comparison?.tone
          ? 'Green highlights show pitch sections that closely match the reference.'
          : 'Partial contours are shown when available; a score needs clear pitch from both recordings.'}</p>
      </>}
    </section>
  )
}