import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import type { VocabularyItem } from './vocabulary'
import type { Language, PracticeMode } from './types/curriculum'
import PitchComparison from './PitchComparison'
import { startSpeechScoring, type SpeechScoreResult, type SpeechScoringSession } from './utils/speechScorer'

type AudioPracticeProps = {
  item: VocabularyItem
  mode: PracticeMode
  lang?: Language
  category?: 'toddler' | 'adult'
  onPronunciationScore?: ((score: number) => void) | undefined
}

export default function AudioPractice({ item, mode, lang = 'zh-CN', category = 'adult', onPronunciationScore }: AudioPracticeProps) {
  const [recording, setRecording] = useState(false)
  const [recordingUrl, setRecordingUrl] = useState('')
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)
  const [speechScore, setSpeechScore] = useState<SpeechScoreResult | null>(null)
  const [speechReady, setSpeechReady] = useState(false)
  const [message, setMessage] = useState('')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const speechSessionRef = useRef<SpeechScoringSession | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordingUrlRef = useRef('')
  const mountedRef = useRef(true)
  const referencePath = mode === 'word'
    ? item.audio_file
    : item.audio_example !== undefined
      ? item.audio_example.trim()
      : item.example
        ? item.audio_file.replace(/(\.[^./]+)$/, '_sentence$1')
        : item.audio_file
  const referenceUrl = referencePath
    ? `/${referencePath.split('/').map(encodeURIComponent).join('/')}`
    : ''

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
      speechSessionRef.current?.stop()
      streamRef.current?.getTracks().forEach((track) => track.stop())
      if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
    }
  }, [])

  useEffect(() => {
    if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
    recordingUrlRef.current = ''
    setRecordingUrl('')
    setRecordedBlob(null)
    setSpeechScore(null)
    setSpeechReady(false)
    setMessage('')
  }, [mode])

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMessage('Recording is not supported in this browser. Try a current browser on localhost or HTTPS.')
      return
    }
    try {
      setMessage('')
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      streamRef.current = stream
      chunksRef.current = []
      const recorder = new MediaRecorder(stream)
      recorderRef.current = recorder
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data) }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        speechSessionRef.current?.stop()
        if (!mountedRef.current) return
        if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        const url = URL.createObjectURL(blob)
        recordingUrlRef.current = url
        setRecordingUrl(url)
        setRecordedBlob(blob)
        setRecording(false)
      }
      recorder.start()
      setSpeechScore(null)
      setSpeechReady(false)
      const speechSession = startSpeechScoring(mode === 'word' ? item.word : (item.example || item.word), lang)
      speechSessionRef.current = speechSession
      void speechSession.result.then((score) => {
        if (!mountedRef.current) return
        setSpeechScore(score)
        setSpeechReady(true)
      })
      setRecording(true)
    } catch {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      setMessage('Microphone access was unavailable or denied. Check your browser permissions.')
    }
  }

  return (
    <div className="audio-practice">
      <div className="audio-actions">
        <button
          className={`record-button ${recording ? 'is-recording' : ''}`}
          onClick={recording ? () => recorderRef.current?.stop() : startRecording}
          aria-label={recording ? 'Stop recording' : `Record yourself saying ${mode}`}
        >
          {recording ? <Square size={16} fill="currentColor" /> : <Mic size={17} />} {recording ? 'Stop recording' : 'Record yourself'}
        </button>
      </div>
      {recording && <p className="audio-note recording-note"><span /> Recording on this device</p>}
      {recordingUrl && <div className="recorded-audio"><span>Your recording</span><audio controls src={recordingUrl} /></div>}
      {message && <p className="audio-note error-note" role="status">{message}</p>}
      <PitchComparison
        referenceUrl={referenceUrl}
        recording={recordedBlob}
        speechScore={speechScore}
        speechReady={speechReady}
        category={category}
        onScore={onPronunciationScore}
      />
    </div>
  )
}