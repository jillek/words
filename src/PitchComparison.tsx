import { useEffect, useRef, useState } from 'react'
import { decodePitch, type PitchContour, type PitchPoint } from './pitch'
import { comparePitchContours, MATCH_TOLERANCE_SEMITONES, type ToneComparison } from './utils/dtw'
import type { PracticeMode } from './types/curriculum'
import type { AzureAssessmentResult } from './utils/azureSpeech'

type Comparison = { teacher: PitchContour | null; learner: PitchContour | null; tone: ToneComparison | null }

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
  assessment: AzureAssessmentResult | null
  assessmentLoading: boolean
  assessmentMode: PracticeMode
  referenceText: string
  hasExample: boolean
  kidsMode: boolean
  onScore?: ((score: number) => void) | undefined
}

export default function PitchComparison({
  referenceUrl,
  recording,
  assessment,
  assessmentLoading,
  assessmentMode,
  referenceText,
  hasExample,
  kidsMode,
  onScore,
}: PitchComparisonProps) {
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [status, setStatus] = useState('')
  const reportedAssessmentRef = useRef<AzureAssessmentResult | null>(null)

  useEffect(() => {
    if (!recording) {
      setComparison(null)
      setStatus('')
      return
    }
    const controller = new AbortController()
    let active = true
    const capturedRecording = recording
    setComparison(null)
    setStatus('Analyzing pitch…')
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
      let referenceError = false
      if (referenceUrl) {
        try {
          const response = await fetch(referenceUrl, { signal: controller.signal })
          if (response.ok && (response.headers.get('content-type') || '').toLowerCase().startsWith('audio/')) {
            teacher = await response.arrayBuffer().then(decodePitch)
          }
        } catch {
          if (controller.signal.aborted) return
          referenceError = true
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
      } else if (!learner.reliable) {
        setStatus('Not enough clear pitch detected. The recording may be too quiet or noisy; try again in a quieter place.')
      } else if (!teacher) {
        setStatus(referenceError
          ? 'The reference audio could not be loaded.'
          : 'Reference audio is not available for this practice mode.')
      } else if (!teacher.reliable) {
        setStatus('The reference audio does not contain enough clear pitch to compare.')
      } else {
        setStatus('')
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
  const accuracyScore = assessment?.accuracyScore ?? null
  const passed = assessment
    ? kidsMode
      ? assessment.accuracyScore >= 45 || assessment.recognitionStatus === 'Success'
      : assessment.accuracyScore >= 75
    : false
  const starCount = accuracyScore === null
    ? 0
    : accuracyScore >= 85
      ? 3
      : passed
        ? 2
        : 1
  const noMatchForSingleWord = assessment?.recognitionStatus === 'NoMatch' &&
    assessmentMode === 'word' &&
    !/\s/u.test(referenceText.trim()) &&
    hasExample

  useEffect(() => {
    if (!assessment || assessment.recognitionStatus !== 'Success') return
    if (reportedAssessmentRef.current === assessment) return
    reportedAssessmentRef.current = assessment
    onScore?.(assessment.accuracyScore)
  }, [assessment, onScore])

  return (
    <section className="pitch-comparison" aria-label="Pronunciation scoring">
      <div className="pitch-heading"><strong>Pronunciation assessment</strong></div>
      {!recording && !assessment && !assessmentLoading && (
        <p className="pitch-status">Record yourself to see your pronunciation assessment.</p>
      )}
      {assessmentLoading && <p className="pitch-status" role="status">Assessing your pronunciation…</p>}
      {status && <p className="pitch-status" role="status">{status}</p>}
      {assessment && <div className={`score-card ${kidsMode ? 'score-card--toddler' : ''}`} aria-live="polite">
        <div className="score-overall">
          <span className="score-label">Azure accuracy</span>
          {kidsMode ? (
            <>
              <span className="score-stars" aria-label={`${starCount} out of 3 stars`}>
                {'★'.repeat(starCount)}{'☆'.repeat(3 - starCount)}
              </span>
              <strong className="score-feedback">
                {passed ? 'Great speaking! Keep it up!' : 'Nice try! Let’s practice again!'}
              </strong>
            </>
          ) : (
            <>
              <strong className="score-number">{assessment.accuracyScore}%</strong>
              <span className="score-badge">{passed ? 'Passed' : 'Keep practicing'}</span>
            </>
          )}
        </div>
        <div className="score-breakdown">
          <span className="score-chip">
            Recognition
            <strong>{assessment.recognitionStatus}</strong>
          </span>
        </div>
      </div>}
      {noMatchForSingleWord && (
        <p className="pitch-note" role="status">
          This single word was hard to recognize. Try recording the full example sentence for a more accurate assessment.
        </p>
      )}
      {!kidsMode && assessment?.words.length ? (
        <div className="assessment-words" aria-label="Word pronunciation accuracy">
          {assessment.words.map((word, index) => {
            const scoreClass = word.accuracyScore >= 80
              ? 'assessment-word--good'
              : word.accuracyScore >= 60
                ? 'assessment-word--medium'
                : 'assessment-word--low'
            return (
              <span
                key={`${word.word}:${index}`}
                className={`assessment-word ${scoreClass}`}
                aria-label={`${word.word}, ${word.accuracyScore}% accuracy`}
                title={`${word.accuracyScore}% accuracy${word.errorType !== 'None' ? ` · ${word.errorType}` : ''}`}
              >
                {word.word}
                {word.syllables.length > 0 && (
                  <span className="assessment-word-syllables">
                    {word.syllables.map((syllable, syllableIndex) => {
                      const syllableClass = syllable.accuracyScore >= 80
                        ? 'assessment-word--good'
                        : syllable.accuracyScore >= 60
                          ? 'assessment-word--medium'
                          : 'assessment-word--low'
                      return (
                        <span
                          key={`${syllable.syllable}:${syllableIndex}`}
                          className={`assessment-syllable ${syllableClass}`}
                          title={`${syllable.accuracyScore}% accuracy${syllable.errorType !== 'None' ? ` · ${syllable.errorType}` : ''}`}
                        >
                          {syllable.syllable}
                        </span>
                      )
                    })}
                  </span>
                )}
              </span>
            )
          })}
        </div>
      ) : null}
      {assessment?.recognizedText && (
        <p className="pitch-note">Recognized: {assessment.recognizedText}</p>
      )}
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