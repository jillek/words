import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import type { VocabularyItem } from './vocabulary'
import type { Language, PracticeMode } from './types/curriculum'
import PitchComparison from './PitchComparison'
import {
  assessPronunciation,
  azureLocaleForLanguage,
  type AzureAssessmentResult,
} from './utils/azureSpeech'
import { WavRecorder } from './utils/wavRecorder'

type AudioPracticeProps = {
  item: VocabularyItem
  mode: PracticeMode
  lang?: Language
  kidsMode?: boolean
  onPronunciationScore?: ((score: number) => void) | undefined
}

const maximumRecordingDurationMs = 15_000

export default function AudioPractice({
  item,
  mode,
  lang = 'zh-CN',
  kidsMode = false,
  onPronunciationScore,
}: AudioPracticeProps) {
  const [recording, setRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const [assessing, setAssessing] = useState(false)
  const [recordingUrl, setRecordingUrl] = useState('')
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)
  const [assessment, setAssessment] = useState<AzureAssessmentResult | null>(null)
  const [assessmentMode, setAssessmentMode] = useState<PracticeMode>(mode)
  const [assessmentReferenceText, setAssessmentReferenceText] = useState('')
  const [assessmentReferenceUrl, setAssessmentReferenceUrl] = useState('')
  const [message, setMessage] = useState('')
  const recorderRef = useRef<WavRecorder | null>(null)
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const recordingActiveRef = useRef(false)
  const startingRef = useRef(false)
  const mountedRef = useRef(true)
  const recordingUrlRef = useRef('')
  const previousModeRef = useRef(mode)
  const recordingTargetRef = useRef<{ referenceText: string; referenceUrl: string } | null>(null)
  const referenceText = mode === 'word' ? item.word : (item.example || item.word)
  const wordAudioPath = item.audio_file.trim()
  const sentenceAudioPath = item.audio_example !== undefined
    ? item.audio_example.trim()
    : item.example
      ? item.audio_file.replace(/(\.[^./]+)$/, '_sentence$1')
      : item.audio_file
  const referencePath = mode === 'word' ? wordAudioPath : sentenceAudioPath
  const referenceUrl = referencePath
    ? `/${referencePath.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')}`
    : ''

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      recordingActiveRef.current = false
      if (recordingTimeoutRef.current !== null) clearTimeout(recordingTimeoutRef.current)
      const recorder = recorderRef.current
      recorderRef.current = null
      if (recorder) void recorder.stop()
      if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
    }
  }, [])

  useEffect(() => {
    if (previousModeRef.current === mode) return
    previousModeRef.current = mode
    if (recording || assessing) return
    if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
    recordingUrlRef.current = ''
    setRecordingUrl('')
    setRecordedBlob(null)
    setAssessment(null)
    setAssessmentMode(mode)
    setAssessmentReferenceText('')
    setAssessmentReferenceUrl('')
    setMessage('')
  }, [assessing, mode, recording])

  async function stopRecording() {
    if (!recordingActiveRef.current) return
    recordingActiveRef.current = false
    if (recordingTimeoutRef.current !== null) {
      clearTimeout(recordingTimeoutRef.current)
      recordingTimeoutRef.current = null
    }
    const recorder = recorderRef.current
    recorderRef.current = null
    setRecording(false)
    setAssessing(true)

    try {
      if (!recorder) throw new Error('The microphone recording could not be completed.')
      const audio = await recorder.stop(maximumRecordingDurationMs)
      if (!mountedRef.current) return
      const url = URL.createObjectURL(audio)
      if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
      recordingUrlRef.current = url
      setRecordingUrl(url)
      setRecordedBlob(audio)
      const target = recordingTargetRef.current
      if (!target) throw new Error('The pronunciation practice target is unavailable.')
      const result = await assessPronunciation(audio, target.referenceText, azureLocaleForLanguage(lang))
      if (mountedRef.current) setAssessment(result)
    } catch (error) {
      if (mountedRef.current) {
        setMessage(error instanceof Error ? error.message : 'Pronunciation assessment failed.')
      }
    } finally {
      if (mountedRef.current) setAssessing(false)
    }
  }

  async function startRecording() {
    if (recording || startingRef.current || assessing) return
    startingRef.current = true
    setStarting(true)
    setMessage('')
    setAssessment(null)
    setRecordedBlob(null)
    if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
    recordingUrlRef.current = ''
    setRecordingUrl('')

    const recorder = new WavRecorder()
    try {
      await recorder.start()
      if (!mountedRef.current) {
        await recorder.stop()
        return
      }
      recorderRef.current = recorder
      recordingActiveRef.current = true
      setAssessmentMode(mode)
      setAssessmentReferenceText(referenceText)
      setAssessmentReferenceUrl(referenceUrl)
      recordingTargetRef.current = { referenceText, referenceUrl }
      setRecording(true)
      recordingTimeoutRef.current = setTimeout(() => {
        void stopRecording()
      }, maximumRecordingDurationMs)
    } catch (error) {
      if (mountedRef.current) {
        setMessage(error instanceof Error
          ? error.message
          : 'Microphone access was unavailable or denied. Check your browser permissions.')
      }
    } finally {
      startingRef.current = false
      if (mountedRef.current) setStarting(false)
    }
  }

  return (
    <div className="audio-practice">
      <div className="audio-actions">
        <button
          className={`record-button ${recording ? 'is-recording' : ''}`}
          onClick={recording ? () => void stopRecording() : () => void startRecording()}
          disabled={starting || assessing}
          aria-label={recording ? 'Stop recording' : `Record yourself saying ${mode}`}
        >
          {recording ? <Square size={16} fill="currentColor" /> : <Mic size={17} />}
          {recording ? 'Stop recording' : starting ? 'Starting…' : assessing ? 'Assessing…' : 'Record yourself'}
        </button>
      </div>
      {recording && <p className="audio-note recording-note"><span /> Recording on this device (max 15 seconds)</p>}
      {recordingUrl && <div className="recorded-audio"><span>Your recording</span><audio controls src={recordingUrl} /></div>}
      {message && <p className="audio-note error-note" role="alert">{message}</p>}
      <PitchComparison
        referenceUrl={assessmentReferenceUrl}
        recording={recordedBlob}
        assessment={assessment}
        assessmentLoading={assessing}
        assessmentMode={assessmentMode}
        referenceText={assessmentReferenceText}
        hasExample={Boolean(item.example)}
        kidsMode={kidsMode}
        onScore={onPronunciationScore}
      />
    </div>
  )
}
