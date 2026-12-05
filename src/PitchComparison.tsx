import { useEffect, useRef, useState } from 'react'
import { decodePitch, type PitchContour } from './pitch'
import { comparePitchContours } from './utils/dtw'
import type { PracticeMode } from './types/curriculum'
import type { AzureAssessmentResult } from './utils/azureSpeech'

type PitchComparisonProps = {
  referenceUrl: string
  recording: Blob | null
  assessment: AzureAssessmentResult | null
  assessmentLoading: boolean
  assessmentMode: PracticeMode
  referenceText: string
  hasExample: boolean
  kidsMode: boolean
  toddler: boolean
  onScore?: ((score: number) => void) | undefined
}

export default function PitchComparison({
  referenceUrl, recording, assessment, assessmentLoading, assessmentMode,
  referenceText, hasExample, kidsMode, toddler, onScore,
}: PitchComparisonProps) {
  const [status, setStatus] = useState('')
  const reportedAssessmentRef = useRef<AzureAssessmentResult | null>(null)

  useEffect(() => {
    if (!recording) {
      setStatus('')
      return
    }
    const controller = new AbortController()
    let active = true
    const capturedRecording = recording
    setStatus('')
    async function analyze() {
      let learner: PitchContour
      try {
        learner = await capturedRecording.arrayBuffer().then(decodePitch)
      } catch {
        if (active) setStatus('Pitch analysis could not decode your recording in this browser.')
        return
      }
      if (!active) return

      let teacher: PitchContour | null = null
      if (referenceUrl) {
        try {
          const response = await fetch(referenceUrl, { signal: controller.signal })
          if (response.ok && (response.headers.get('content-type') || '').toLowerCase().startsWith('audio/')) {
            teacher = await response.arrayBuffer().then(decodePitch)
          }
        } catch {
          if (controller.signal.aborted) return
          if (active) setStatus('The reference audio could not be loaded.')
          return
        }
      }
      if (!active) return
      if (teacher?.reliable && learner.reliable) {
        comparePitchContours(teacher, learner)
      } else if (!learner.reliable) {
        setStatus('Not enough clear pitch detected. Try again in a quieter place.')
      } else if (!teacher) {
        setStatus('Reference audio is not available for pitch comparison.')
      } else {
        setStatus('The reference audio does not contain enough clear pitch to compare.')
      }
    }
    void analyze()
    return () => { active = false; controller.abort() }
  }, [referenceUrl, recording])

  useEffect(() => {
    if (!assessment || assessment.recognitionStatus !== 'Success') return
    if (reportedAssessmentRef.current === assessment) return
    reportedAssessmentRef.current = assessment
    onScore?.(assessment.accuracyScore)
  }, [assessment, onScore])

  const passed = assessment
    ? kidsMode
      ? assessment.accuracyScore >= 45 || assessment.recognitionStatus === 'Success'
      : assessment.accuracyScore >= 75
    : false
  const noMatchForSingleWord = assessment?.recognitionStatus === 'NoMatch' &&
    assessmentMode === 'word' && !/\s/u.test(referenceText.trim()) && hasExample

  if (assessmentLoading || !assessment) return null
  const starCount = assessment.accuracyScore >= 85 ? 3 : passed ? 2 : 1
  return (
    <section className="voice-note-feedback" aria-label="Pronunciation feedback" aria-live="polite">
      <span className="score-stars" role="img" aria-label={`Pronunciation assessment: ${starCount} out of 3 stars`}>
        {'★'.repeat(starCount)}{'☆'.repeat(3 - starCount)}
      </span>
      <strong>{passed ? 'Great speaking! Keep it up!' : 'Nice try! Let’s practice again!'}</strong>
      {noMatchForSingleWord && (
        <p>Try the full example sentence for better recognition.</p>
      )}
      {!toddler && status && <p>{status}</p>}
    </section>
  )
}
