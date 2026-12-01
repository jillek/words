import { useEffect, useRef, useState } from 'react'
import { Mic, Pause, Play, Square } from 'lucide-react'
import type { VocabularyItem } from './vocabulary'

export default function AudioPractice({ item }: { item: VocabularyItem }) {
  const [available, setAvailable] = useState<boolean | null>(null)
  const [playing, setPlaying] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordingUrl, setRecordingUrl] = useState('')
  const [message, setMessage] = useState('')
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordingUrlRef = useRef('')
  const mountedRef = useRef(true)
  const audioUrl = `/${item.audio_file.split('/').map(encodeURIComponent).join('/')}`

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
      streamRef.current?.getTracks().forEach((track) => track.stop())
      if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setAvailable(null)
    fetch(audioUrl, { method: 'HEAD', signal: controller.signal })
      .then((response) => setAvailable(response.ok && (response.headers.get('content-type') || '').toLowerCase().startsWith('audio/')))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setAvailable(false)
      })
    return () => controller.abort()
  }, [audioUrl])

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
        if (!mountedRef.current) return
        if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current)
        const url = URL.createObjectURL(new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' }))
        recordingUrlRef.current = url
        setRecordingUrl(url)
        setRecording(false)
      }
      recorder.start()
      setRecording(true)
    } catch {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      setMessage('Microphone access was unavailable or denied. Check your browser permissions.')
    }
  }

  return (
    <div className="audio-practice">
      <audio ref={audioRef} src={audioUrl} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => setAvailable(false)} />
      <div className="audio-actions">
        <button className="primary-button" onClick={toggleAudio} disabled={available !== true}>
          {playing ? <Pause size={17} /> : <Play size={17} fill="currentColor" />} Listen
        </button>
        <button className={`record-button ${recording ? 'is-recording' : ''}`} onClick={recording ? () => recorderRef.current?.stop() : startRecording}>
          {recording ? <Square size={16} fill="currentColor" /> : <Mic size={17} />} {recording ? 'Stop recording' : 'Record yourself'}
        </button>
      </div>
      {available === false && <p className="audio-note">Audio not available for this word yet.</p>}
      {recording && <p className="audio-note recording-note"><span /> Recording on this device</p>}
      {recordingUrl && <div className="recorded-audio"><span>Your recording</span><audio controls src={recordingUrl} /></div>}
      {message && <p className="audio-note error-note" role="status">{message}</p>}
    </div>
  )
}