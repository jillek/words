import { useEffect, useRef, useState } from 'react'
import { Mic, Pause, Play, Square } from 'lucide-react'
import type { VocabularyItem } from './vocabulary'
import type { Language } from './types/curriculum'
import PitchComparison from './PitchComparison'
import { startSpeechScoring, type SpeechScoreResult, type SpeechScoringSession } from './utils/speechScorer'

type AudioPracticeProps = {
  item: VocabularyItem
  lang?: Language
  category?: 'toddler' | 'adult'
  onPronunciationScore?: ((score: number) => void) | undefined
}

export default function AudioPractice({ item, lang = 'zh-CN', category = 'adult', onPronunciationScore }: AudioPracticeProps) {
  const [available, setAvailable] = useState<boolean | null>(null)
  const [playing, setPlaying] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordingUrl, setRecordingUrl] = useState('')
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)
  const [speechScore, setSpeechScore] = useState<SpeechScoreResult | null>(null)
  const [speechReady, setSpeechReady] = useState(false)
  const [mode, setMode] = useState<'word' | 'sentence'>('word')
  const [referenceAvailable, setReferenceAvailable] = useState<boolean | null>(null)
  const [referencePlaying, setReferencePlaying] = useState(false)
  const [message, setMessage] = useState('')
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const referenceRef = useRef<HTMLAudioElement | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const speechSessionRef = useRef<SpeechScoringSession | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordingUrlRef = useRef('')
  const mountedRef = useRef(true)
  const audioUrl = `/${item.audio_file.split('/').map(encodeURIComponent).join('/')}`
  const legacyReferencePath = item.example
    ? item.audio_file.replace(/(\.[^./]+)$/, `_${mode}$1`)
    : item.audio_file
  const referencePath = item.audio_example !== undefined
    ? mode === 'word' ? item.audio_file : item.audio_example.trim()
    : legacyReferencePath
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
    if (!referenceUrl) {
      setReferenceAvailable(false)
      setReferencePlaying(false)
      return
    }
    const controller = new AbortController()
    setAvailable(null)
    fetch(audioUrl, { method: 'HEAD', signal: controller.signal })
      .then((response) => setAvailable(response.ok && (response.headers.get('content-type') || '').toLowerCase().startsWith('audio/')))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setAvailable(false)
      })
    return () => controller.abort()
  }, [audioUrl])

  useEffect(() => {
    const controller = new AbortController()
    setReferenceAvailable(null)
    setReferencePlaying(false)
    fetch(referenceUrl, { method: 'HEAD', signal: controller.signal })
      .then((response) => setReferenceAvailable(response.ok && (response.headers.get('content-type') || '').toLowerCase().startsWith('audio/')))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setReferenceAvailable(false)
      })
    return () => controller.abort()
  }, [referenceUrl])

  async function toggleAudio() {
    const audio = audioRef.current
    if (!audio) return
    if (!audio.paused) {
      audio.pause()
      return
    }
    try {
      await audio.play()
    } catch {
      setMessage('Audio could not be played. Check that the MP3 is available.')
    }
  }

  async function toggleReference() {
    const audio = referenceRef.current
    if (!audio) return
    if (!audio.paused) { audio.pause(); return }
    try { await audio.play() } catch { setMessage('Reference audio could not be played.') }
  }

  function changeMode(nextMode: 'word' | 'sentence') {
    if (recording || mode === nextMode) return
    referenceRef.current?.pause()
    if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
    recordingUrlRef.current = ''
    setRecordingUrl('')
    setRecordedBlob(null)
    setSpeechScore(null)
    setSpeechReady(false)
    setMessage('')
    setMode(nextMode)
  }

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
      {item.audio_file && <audio ref={audioRef} src={audioUrl} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => setAvailable(false)} />}
      {item.audio_file && <div className="audio-actions">
        <button className="primary-button" onClick={toggleAudio} disabled={available !== true}>
          {playing ? <Pause size={17} /> : <Play size={17} fill="currentColor" />} {item.audio_example !== undefined ? 'Listen to word' : 'Listen to word + example'}
        </button>
      </div>}
      {item.audio_file && available === false && <p className="audio-note">Word audio is not available yet.</p>}
      <div className="practice-modes" role="group" aria-label="Pronunciation practice type">
        <button className={mode === 'word' ? 'active' : ''} aria-pressed={mode === 'word'} disabled={recording} onClick={() => changeMode('word')}>Word</button>
        {item.example && <button className={mode === 'sentence' ? 'active' : ''} aria-pressed={mode === 'sentence'} disabled={recording} onClick={() => changeMode('sentence')}>Sentence</button>}
      </div>
      <p className="practice-prompt" lang={lang}>{mode === 'word' ? item.word : (item.example || item.word)}</p>
      {referenceUrl && <audio ref={referenceRef} src={referenceUrl} onPlay={() => setReferencePlaying(true)} onPause={() => setReferencePlaying(false)} onEnded={() => setReferencePlaying(false)} onError={() => setReferenceAvailable(false)} />}
      <div className="audio-actions">
        <button className="reference-button" onClick={toggleReference} disabled={referenceAvailable !== true}>
          {referencePlaying ? <Pause size={16} /> : <Play size={16} />} Listen to {mode}
        </button>
        <button className={`record-button ${recording ? 'is-recording' : ''}`} onClick={recording ? () => recorderRef.current?.stop() : startRecording}>
          {recording ? <Square size={16} fill="currentColor" /> : <Mic size={17} />} {recording ? 'Stop recording' : 'Record yourself'}
        </button>
      </div>
      {referenceAvailable === false && <p className="audio-note">{mode === 'word' ? 'Word' : 'Sentence'} reference audio not available yet.</p>}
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