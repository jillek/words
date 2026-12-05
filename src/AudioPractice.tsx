import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { LoaderCircle, Mic, MicOff } from 'lucide-react'
import type { VocabularyItem } from './vocabulary'
import type { Language, PracticeMode } from './types/curriculum'
import PitchComparison from './PitchComparison'
import { assessPronunciation, azureLocaleForLanguage, type AzureAssessmentResult } from './utils/azureSpeech'
import { WavRecorder } from './utils/wavRecorder'
import './AudioPractice.css'

type AudioPracticeProps = {
  item: VocabularyItem
  mode: PracticeMode
  lang?: Language
  kidsMode?: boolean
  toddler?: boolean
  onPronunciationScore?: ((score: number) => void) | undefined
}

type HoldSession = {
  recorder: WavRecorder
  held: boolean
  cancelled: boolean
  startedAt: number | null
  mode: PracticeMode
  referenceText: string
  referenceUrl: string
}

const maximumRecordingDurationMs = 6_000
const minimumRecordingDurationMs = 400

function hapticPulse() {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try { navigator.vibrate(15) } catch { /* Optional haptics. */ }
  }
}

export default function AudioPractice({
  item, mode, lang = 'zh-CN', kidsMode = false, toddler = false, onPronunciationScore,
}: AudioPracticeProps) {
  const [recording, setRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const [assessing, setAssessing] = useState(false)
  const [wiggle, setWiggle] = useState(false)
  const [level, setLevel] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)
  const [assessment, setAssessment] = useState<AzureAssessmentResult | null>(null)
  const [assessmentMode, setAssessmentMode] = useState<PracticeMode>(mode)
  const [assessmentReferenceText, setAssessmentReferenceText] = useState('')
  const [assessmentReferenceUrl, setAssessmentReferenceUrl] = useState('')
  const [message, setMessage] = useState('')
  const [micUnavailable, setMicUnavailable] = useState(false)
  const mountedRef = useRef(true)
  const sessionRef = useRef<HoldSession | null>(null)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const animationRef = useRef<number | null>(null)
  const pointerRef = useRef<number | null>(null)
  const previousModeRef = useRef(mode)
  const referenceText = mode === 'word' ? item.word : (item.example || item.word)
  const referencePath = mode === 'word'
    ? item.audio_file.trim()
    : item.audio_example !== undefined
      ? item.audio_example.trim()
      : item.example ? item.audio_file.replace(/(\.[^./]+)$/, '_sentence$1') : item.audio_file
  const referenceUrl = referencePath
    ? `/${referencePath.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')}`
    : ''

  function clearRecordingTimers() {
    if (timeoutRef.current !== null) clearTimeout(timeoutRef.current)
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current)
    timeoutRef.current = null
    animationRef.current = null
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearRecordingTimers()
      const session = sessionRef.current
      sessionRef.current = null
      if (session) {
        session.held = false
        session.cancelled = true
        if (session.startedAt !== null) {
          void session.recorder.stop().catch((error: unknown) => console.error('Could not release microphone:', error))
        }
      }
    }
  }, [])

  useEffect(() => {
    if (previousModeRef.current === mode) return
    previousModeRef.current = mode
    if (sessionRef.current || assessing) return
    setRecordedBlob(null)
    setAssessment(null)
    setMessage('')
  }, [assessing, mode])

  async function finishRecording(session: HoldSession, discard: boolean) {
    if (sessionRef.current !== session || session.startedAt === null) return
    sessionRef.current = null
    clearRecordingTimers()
    const duration = performance.now() - session.startedAt
    const tooShort = duration < minimumRecordingDurationMs
    setRecording(false)
    setLevel(0)
    hapticPulse()
    if (tooShort && !discard) {
      setWiggle(true)
      setMessage('Hold the microphone to speak.')
    }
    if (!discard && !tooShort) setAssessing(true)
    try {
      const audio = await session.recorder.stop(maximumRecordingDurationMs)
      if (!mountedRef.current || discard || tooShort) return
      setRecordedBlob(audio)
      const result = await assessPronunciation(audio, session.referenceText, azureLocaleForLanguage(lang))
      if (mountedRef.current) setAssessment(result)
    } catch (error) {
      if (mountedRef.current) {
        setMessage(error instanceof Error ? error.message : 'Pronunciation assessment failed.')
      } else {
        console.error('Could not finish recording:', error)
      }
    } finally {
      if (mountedRef.current) setAssessing(false)
    }
  }

  async function beginHold() {
    if (sessionRef.current || assessing) return
    const session: HoldSession = {
      recorder: new WavRecorder(), held: true, cancelled: false, startedAt: null,
      mode, referenceText, referenceUrl,
    }
    sessionRef.current = session
    setStarting(true)
    setWiggle(false)
    setMessage('')
    setMicUnavailable(false)
    setAssessment(null)
    setRecordedBlob(null)

    try {
      await session.recorder.start()
      if (!mountedRef.current || sessionRef.current !== session || !session.held) {
        if (sessionRef.current === session) sessionRef.current = null
        await session.recorder.stop()
        if (mountedRef.current && !session.cancelled) {
          setWiggle(true)
          setMessage('Hold the microphone to speak.')
        }
        return
      }
      session.startedAt = performance.now()
      setAssessmentMode(session.mode)
      setAssessmentReferenceText(session.referenceText)
      setAssessmentReferenceUrl(session.referenceUrl)
      setElapsed(0)
      setRecording(true)
      hapticPulse()
      const updateLevel = () => {
        if (sessionRef.current !== session || session.startedAt === null) return
        setLevel(session.recorder.getLevel())
        setElapsed(Math.min(maximumRecordingDurationMs, performance.now() - session.startedAt))
        animationRef.current = requestAnimationFrame(updateLevel)
      }
      animationRef.current = requestAnimationFrame(updateLevel)
      timeoutRef.current = setTimeout(() => {
        session.held = false
        void finishRecording(session, false)
      }, maximumRecordingDurationMs)
    } catch (error) {
      if (sessionRef.current === session) sessionRef.current = null
      if (mountedRef.current) {
        setMicUnavailable(true)
        setMessage(error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')
          ? 'Please allow microphone access to speak.'
          : error instanceof Error ? error.message : 'Microphone unavailable. Please try again.')
      } else {
        console.error('Could not start recording:', error)
      }
    } finally {
      if (mountedRef.current) setStarting(false)
    }
  }

  function endHold(cancelled = false) {
    const session = sessionRef.current
    if (!session) return
    session.held = false
    session.cancelled = cancelled
    if (session.startedAt !== null) void finishRecording(session, cancelled)
  }

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || sessionRef.current || assessing) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    pointerRef.current = event.pointerId
    void beginHold()
  }

  function handlePointerEnd(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    if (pointerRef.current !== event.pointerId) return
    pointerRef.current = null
    endHold(cancelled)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      event.preventDefault()
      void beginHold()
    }
  }

  return (
    <div className="audio-practice voice-note">
      <div className={`voice-note-activity ${recording || assessing ? 'is-visible' : ''}`} aria-hidden="true">
        {assessing ? <LoaderCircle className="voice-note-spinner" /> : (
          <div className="voice-note-waveform">
            {[0.45, 0.7, 1, 0.65, 0.4].map((scale, index) => (
              <span key={index} style={{ height: `${6 + level * scale * 28}px` }} />
            ))}
          </div>
        )}
        {!toddler && recording && <span className="voice-note-timer">{(elapsed / 1000).toFixed(1)}s</span>}
      </div>
      {starting && <p className="voice-note-hint" role="status">Opening microphone…</p>}
      {assessing && <p className="voice-note-hint" role="status">Checking your pronunciation…</p>}
      {message && <p id="voice-note-message" className="voice-note-message" role="status">{message}</p>}
      <PitchComparison
        referenceUrl={assessmentReferenceUrl}
        recording={recordedBlob}
        assessment={assessment}
        assessmentLoading={assessing}
        assessmentMode={assessmentMode}
        referenceText={assessmentReferenceText}
        hasExample={Boolean(item.example)}
        kidsMode={kidsMode}
        toddler={toddler}
        onScore={onPronunciationScore}
      />
      <button
        type="button"
        className={`voice-note-button ${recording ? 'is-recording' : ''} ${wiggle ? 'is-wiggling' : ''}`}
        disabled={assessing}
        aria-label={recording ? 'Release to stop recording' : `Hold to record ${mode}`}
        aria-describedby={message ? 'voice-note-message' : undefined}
        onPointerDown={handlePointerDown}
        onPointerUp={(event) => handlePointerEnd(event)}
        onPointerCancel={(event) => handlePointerEnd(event, true)}
        onPointerLeave={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) handlePointerEnd(event, true)
        }}
        onLostPointerCapture={(event) => handlePointerEnd(event, true)}
        onKeyDown={handleKeyDown}
        onKeyUp={(event) => {
          if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault()
            endHold()
          }
        }}
        onBlur={() => endHold(true)}
        onContextMenu={(event) => event.preventDefault()}
        onAnimationEnd={() => setWiggle(false)}
      >
        {micUnavailable ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}
      </button>
      {!toddler && !starting && !assessing && <p className="voice-note-hint">Hold to speak</p>}
    </div>
  )
}
