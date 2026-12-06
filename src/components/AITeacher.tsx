import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, MessageCircle, Mic, Send, Square, Volume2 } from 'lucide-react'
import { apiFetch } from '../utils/api'
import { getSessionToken } from '../utils/authSession'
import { WavRecorder } from '../utils/wavRecorder'
import { BrowserSpeechError, loadVoices, speak } from '../lib/browserSpeech'
import './AITeacher.css'

type Locale = 'zh-CN' | 'zh-HK' | 'nl-NL'
type Scenario = { id: string; locale: Locale; title: string; situation: string }
type Conversation = { id: string; locale: Locale; scenarioId: string; title: string; updatedAt: string }
type Turn = {
  id: number | null
  role: 'user' | 'teacher'
  spokenText: string
  phonetic: string | null
  translation: string | null
  coachingTip: string | null
  nativeSuggestion: string | null
  pronunciationScore: number | null
  pronunciationDetails: string | null
  saved?: number
}
type SavedPhrase = Turn & { locale: Locale; title: string }
type Plan = 'guest' | 'free' | 'pro'

async function jsonRequest(path: string, init?: RequestInit): Promise<unknown> {
  const response = await apiFetch(path, init)
  const result: unknown = await response.json()
  if (!response.ok) {
    const message = typeof result === 'object' && result !== null && 'error' in result && typeof result.error === 'string'
      ? result.error : `Request failed (${response.status}).`
    throw new Error(message)
  }
  return result
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isLocale(value: unknown): value is Locale {
  return value === 'zh-CN' || value === 'zh-HK' || value === 'nl-NL'
}

function parseScenario(value: unknown): Scenario {
  if (!isRecord(value) || typeof value.id !== 'string' || !isLocale(value.locale)
    || typeof value.title !== 'string' || typeof value.situation !== 'string') {
    throw new Error('The scenario list is invalid.')
  }
  return { id: value.id, locale: value.locale, title: value.title, situation: value.situation }
}

function parseConversation(value: unknown): Conversation {
  if (!isRecord(value) || typeof value.id !== 'string' || !isLocale(value.locale)
    || typeof value.scenarioId !== 'string' || typeof value.title !== 'string'
    || typeof value.updatedAt !== 'string') throw new Error('The conversation is invalid.')
  return { id: value.id, locale: value.locale, scenarioId: value.scenarioId, title: value.title, updatedAt: value.updatedAt }
}

function parseTurn(value: unknown): Turn {
  if (!isRecord(value) || !(value.id === null || typeof value.id === 'number')
    || (value.role !== 'teacher' && value.role !== 'user') || typeof value.spokenText !== 'string') {
    throw new Error('The conversation history is invalid.')
  }
  const optionalString = (item: unknown) => typeof item === 'string' ? item : null
  return {
    id: value.id, role: value.role, spokenText: value.spokenText,
    phonetic: optionalString(value.phonetic), translation: optionalString(value.translation),
    coachingTip: optionalString(value.coachingTip), nativeSuggestion: optionalString(value.nativeSuggestion),
    pronunciationScore: typeof value.pronunciationScore === 'number' ? value.pronunciationScore : null,
    pronunciationDetails: optionalString(value.pronunciationDetails),
    ...(typeof value.saved === 'number' ? { saved: value.saved } : {}),
  }
}

function pronunciationParts(json: string | null): { syllable: string; score: number }[] {
  if (!json) return []
  try {
    const data: unknown = JSON.parse(json)
    return Array.isArray(data) ? data.filter((part): part is { syllable: string; score: number } =>
      isRecord(part) && typeof part.syllable === 'string' && typeof part.score === 'number') : []
  } catch (error) {
    console.error('Could not read pronunciation details:', error)
    return []
  }
}

function TeacherRecorder({ disabled, onAudio, onError, onActiveChange }: {
  disabled: boolean
  onAudio: (audio: Blob) => void
  onError: (message: string) => void
  onActiveChange: (active: boolean) => void
}) {
  const [recording, setRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const mounted = useRef(true)
  const session = useRef<{ recorder: WavRecorder; started: boolean } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const callback = useRef(onAudio)
  callback.current = onAudio

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (timer.current) clearTimeout(timer.current)
      const current = session.current
      session.current = null
      if (current?.started) void current.recorder.stop().catch((error: unknown) => console.error('Could not release microphone:', error))
    }
  }, [])

  async function stop() {
    const current = session.current
    if (!current?.started) return
    session.current = null
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setRecording(false)
    try {
      const audio = await current.recorder.stop(15_000)
      if (mounted.current) {
        onActiveChange(false)
        callback.current(audio)
      }
    } catch (error) {
      if (mounted.current) {
        onActiveChange(false)
        onError(error instanceof Error ? error.message : 'Could not finish recording.')
      }
    }
  }

  async function start() {
    if (session.current || disabled) return
    const current = { recorder: new WavRecorder(), started: false }
    session.current = current
    onActiveChange(true)
    setStarting(true)
    try {
      await current.recorder.start()
      current.started = true
      if (!mounted.current || session.current !== current) {
        await current.recorder.stop()
        return
      }
      setRecording(true)
      timer.current = setTimeout(() => { void stop() }, 15_000)
    } catch (error) {
      session.current = null
      if (mounted.current) {
        onActiveChange(false)
        onError(error instanceof Error ? error.message : 'Microphone unavailable.')
      }
    } finally {
      if (mounted.current) setStarting(false)
    }
  }

  return (
    <button type="button" className={`teacher-mic ${recording ? 'teacher-mic--recording' : ''}`}
      onClick={() => void (recording ? stop() : start())} disabled={disabled || starting}
      aria-label={recording ? 'Stop recording and send' : 'Start recording'}>
      {recording ? <Square size={18} /> : <Mic size={19} />}
    </button>
  )
}

export default function AITeacher({ learnerLanguage }: { learnerLanguage: 'en' | 'nl' | 'yue' }) {
  const [plan, setPlan] = useState<Plan>('guest')
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [threads, setThreads] = useState<Conversation[]>([])
  const [phrases, setPhrases] = useState<SavedPhrase[]>([])
  const [showPhrases, setShowPhrases] = useState(false)
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [history, setHistory] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [guides, setGuides] = useState(true)
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  const [pendingPreview, setPendingPreview] = useState(false)
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioUrls = useRef(new Map<number, string>())
  const [voiceName, setVoiceName] = useState('')
  const sessionVersion = useRef(0)
  const previewId = useRef<string | null>(null)
  const previewRef = useRef({ plan, scenario, history })
  previewRef.current = { plan, scenario, history }

  const refresh = useCallback(async () => {
    const version = sessionVersion.current
    const token = await getSessionToken()
    if (version !== sessionVersion.current) return
    if (!token) {
      setPlan('guest')
      setThreads([])
      setPhrases([])
      return
    }
    const [account, threadList, phraseList] = await Promise.all([
      jsonRequest('/api/me'), jsonRequest('/api/chat/threads'), jsonRequest('/api/chat/phrases'),
    ])
    if (version !== sessionVersion.current) return
    if (!isRecord(account) || !isRecord(account.user) || (account.user.plan !== 'free' && account.user.plan !== 'pro')
      || !isRecord(threadList) || !Array.isArray(threadList.threads)
      || !isRecord(phraseList) || !Array.isArray(phraseList.phrases)) throw new Error('Account details are invalid.')
    setPlan(account.user.plan)
    setThreads(threadList.threads.map(parseConversation))
    setPhrases(phraseList.phrases.map((phrase: unknown) => {
      if (!isRecord(phrase) || !isLocale(phrase.locale) || typeof phrase.title !== 'string') throw new Error('Saved phrases are invalid.')
      return { ...parseTurn(phrase), locale: phrase.locale, title: phrase.title }
    }))
  }, [])

  const savePreview = useCallback(async (selected: Scenario, preview: Turn[]) => {
    if (!previewId.current) throw new Error('The preview could not be saved.')
    const data = await jsonRequest('/api/chat/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ previewId: previewId.current, scenarioId: selected.id, locale: selected.locale, turns: preview }),
    })
    if (!isRecord(data) || !Array.isArray(data.turns)) throw new Error('The saved conversation is invalid.')
    return { conversation: parseConversation(data.conversation), turns: data.turns.map(parseTurn) }
  }, [])

  useEffect(() => {
    let active = true
    void Promise.all([jsonRequest('/api/chat/scenarios'), refresh()]).then(([result]) => {
      if (!active) return
      if (!isRecord(result) || !Array.isArray(result.scenarios)) throw new Error('The scenario list is invalid.')
      setScenarios(result.scenarios.map(parseScenario))
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'AI Teacher is unavailable.')
    })
    const updateAccount = () => {
      const version = ++sessionVersion.current
      const preview = previewRef.current
      setShowPhrases(false)
      setRecording(false)
      setBusy(true)
      void (async () => {
        const token = await getSessionToken()
        if (version !== sessionVersion.current) return
        if (token && preview.plan === 'guest' && preview.scenario && preview.history.length > 0) {
          setPendingPreview(true)
          await refresh()
          const saved = await savePreview(preview.scenario, preview.history)
          if (version !== sessionVersion.current) return
          setConversation(saved.conversation)
          setHistory(saved.turns)
          setPendingPreview(false)
          setNotice('Your preview has been saved to your account.')
          await refresh()
        } else {
          setScenario(null)
          setConversation(null)
          setHistory([])
          setPendingPreview(false)
          await refresh()
        }
      })().catch((error: unknown) => {
        if (version === sessionVersion.current) setMessage(error instanceof Error ? error.message : 'Could not load your account.')
      }).finally(() => {
        if (version === sessionVersion.current) setBusy(false)
      })
    }
    window.addEventListener('littlebylittle:session-change', updateAccount)
    return () => {
      active = false
      sessionVersion.current += 1
      window.removeEventListener('littlebylittle:session-change', updateAccount)
      audioRef.current?.pause()
      audioUrls.current.forEach((url) => URL.revokeObjectURL(url))
      audioUrls.current.clear()
      window.speechSynthesis?.cancel()
    }
  }, [refresh, savePreview])

  useEffect(() => { void loadVoices() }, [])

  function start(next: Scenario) {
    previewId.current = crypto.randomUUID()
    setScenario(next)
    setConversation(null)
    setHistory([])
    setDraft('')
    setRecording(false)
    setPendingPreview(false)
    setMessage('')
    setNotice('')
    setShowPhrases(false)
  }

  async function resume(item: Conversation) {
    setBusy(true)
    setMessage('')
    try {
      const data = await jsonRequest(`/api/chat/threads/${encodeURIComponent(item.id)}`)
      if (!isRecord(data) || !Array.isArray(data.turns)) throw new Error('The conversation is invalid.')
      const restored = parseConversation(data.conversation)
      const next = scenarios.find((entry) => entry.id === restored.scenarioId && entry.locale === restored.locale)
      if (!next) throw new Error('This scenario is no longer available.')
      setScenario(next)
      setConversation(restored)
      setHistory(data.turns.map(parseTurn))
      setShowPhrases(false)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not resume the conversation.')
    } finally {
      setBusy(false)
    }
  }

  async function send(input: string | Blob) {
    if (!scenario || busy || pendingPreview) return
    const version = sessionVersion.current
    setBusy(true)
    setMessage('')
    setNotice('')
    try {
      const form = new FormData()
      form.set('scenarioId', scenario.id)
      form.set('locale', scenario.locale)
      form.set('translationLanguage', learnerLanguage === 'nl' ? 'nl' : 'en')
      if (conversation) form.set('conversationId', conversation.id)
      if (plan === 'guest') form.set('history', JSON.stringify(history.slice(-6).map(({ role, spokenText }) => ({ role, spokenText }))))
      if (typeof input === 'string') form.set('text', input)
      else form.set('audio', input, 'conversation.wav')
      const data = await jsonRequest('/api/chat/turn', { method: 'POST', body: form })
      if (version !== sessionVersion.current) return
      if (!isRecord(data) || !Array.isArray(data.turns)) throw new Error('The teacher response is invalid.')
      const incoming = data.turns.map(parseTurn)
      if (data.conversation === null) setHistory((previous) => [...previous, ...incoming])
      else {
        setConversation(parseConversation(data.conversation))
        setHistory(incoming)
      }
      if (typeof data.notice === 'string') setNotice(data.notice)
      setDraft('')
    } catch (error) {
      if (version === sessionVersion.current) setMessage(error instanceof Error ? error.message : 'Could not send your message.')
    } finally {
      if (version === sessionVersion.current) setBusy(false)
    }
  }

  async function retryPreviewSave() {
    if (!scenario || busy) return
    setBusy(true)
    setMessage('')
    try {
      const saved = await savePreview(scenario, history)
      setConversation(saved.conversation)
      setHistory(saved.turns)
      setPendingPreview(false)
      setNotice('Your preview has been saved to your account.')
      await refresh()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save your preview.')
    } finally { setBusy(false) }
  }

  async function save(turn: Turn) {
    if (!turn.id || plan === 'guest') {
      setMessage('Sign in to save phrases and unlock more daily turns.')
      return
    }
    try {
      await jsonRequest('/api/chat/phrases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turnId: turn.id }) })
      setHistory((previous) => previous.map((entry) => entry.id === turn.id ? { ...entry, saved: 1 } : entry))
      await refresh()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save this phrase.')
    }
  }

  function speechMessage(error: unknown, locale: Locale) {
    const code = error instanceof BrowserSpeechError ? error.code : ''
    if (code === 'unsupported') return "Your browser can't read text aloud."
    if (code === 'language-unavailable' || code === 'voice-unavailable') {
      const language = locale === 'nl-NL' ? 'Dutch' : locale === 'zh-HK' ? 'Cantonese' : 'Mandarin'
      return `No ${language} voice found. On iPhone: Settings → Accessibility → Spoken Content → Voices → add one.`
    }
    return "Couldn't play audio. Check that your iPhone isn't on silent and try again."
  }

  async function playPro(turnId: number) {
    audioRef.current?.pause()
    window.speechSynthesis?.cancel()
    let url = audioUrls.current.get(turnId)
    if (!url) {
      const response = await apiFetch('/api/chat/tts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turnId }),
      })
      if (!response.ok) {
        const result: unknown = await response.json()
        throw new Error(isRecord(result) && typeof result.error === 'string' ? result.error : 'Audio is unavailable.')
      }
      url = URL.createObjectURL(await response.blob())
      audioUrls.current.set(turnId, url)
    }
    audioRef.current = new Audio(url)
    await audioRef.current.play()
  }

  // The free path must reach speechSynthesis.speak() without any await so iOS treats it as user-initiated.
  function play(turn: Turn, locale: Locale) {
    setMessage('')
    setVoiceName('')
    if (plan === 'pro' && turn.id) {
      audioRef.current?.pause()
      void playPro(turn.id).catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'Audio is unavailable.'))
      return
    }
    audioRef.current?.pause()
    speak(turn.spokenText, locale, {
      onVoice: (voice) => { if (import.meta.env.DEV) setVoiceName(voice ? `${voice.name} (${voice.lang})` : 'default voice') },
    }).catch((error: unknown) => setMessage(speechMessage(error, locale)))
  }

  function bubble(turn: Turn, index: number, locale: Locale) {
    const parts = pronunciationParts(turn.pronunciationDetails)
    return <article className={`teacher-bubble teacher-bubble--${turn.role}`} key={turn.id ?? `${turn.role}-${index}`}>
      <div className="teacher-bubble-heading">
        <strong>{turn.role === 'teacher' ? 'Teacher' : 'You'}</strong>
        <button type="button" onClick={() => play(turn, locale)} aria-label="Play message"><Volume2 size={17} /></button>
      </div>
      <p className="teacher-spoken" lang={locale}>{turn.spokenText}</p>
      {guides && turn.phonetic && <p className="teacher-phonetic">{turn.phonetic}</p>}
      {guides && turn.translation && <p className="teacher-translation">{turn.translation}</p>}
      {turn.role === 'user' && turn.nativeSuggestion && <div className="teacher-suggestion"><strong>More natural way to say this</strong><p>{turn.nativeSuggestion}</p>{turn.coachingTip && <small>{turn.coachingTip}</small>}</div>}
      {turn.pronunciationScore !== null && <span className="teacher-score">Pronunciation {Math.round(turn.pronunciationScore)} / 100</span>}
      {parts.length > 0 && <div className="teacher-syllables">{parts.map((part, i) => <span key={i}>{part.syllable}: {Math.round(part.score)}</span>)}</div>}
      {turn.role === 'teacher' && <button className="teacher-save" type="button" onClick={() => void save(turn)} disabled={turn.saved === 1}>
        <Bookmark size={14} /> {turn.saved ? 'Saved' : '+ Save phrase'}
      </button>}
    </article>
  }

  return <main className="teacher-workspace">
    <div className="teacher-heading">
      <div><span className="teacher-kicker">CONVERSATION COACH</span><h1>AI Teacher<span>.</span></h1><p>Practice a little conversation, at your own pace.</p></div>
      <span className="teacher-plan">{plan === 'guest' ? 'Guest preview' : `${plan.toUpperCase()} plan`}</span>
    </div>
    {message && <p className="teacher-message" role="alert">{message}</p>}
    {import.meta.env.DEV && voiceName && <p className="teacher-voice" style={{ opacity: 0.6, fontSize: '0.75rem' }}>Voice: {voiceName}</p>}
    {notice && <p className="teacher-message" role="status">{notice}</p>}
    {plan === 'guest' && <p className="teacher-guest">Try up to 3 preview turns. Sign in to save this conversation and unlock more daily turns. Guest previews stay on this screen until you sign in.</p>}
    {!scenario && !showPhrases && <>
      {plan !== 'guest' && <section><div className="teacher-section-heading"><h2>Continue conversation</h2><button type="button" onClick={() => setShowPhrases(true)}>Saved phrases ({phrases.length})</button></div>
        <div className="teacher-card-grid">{threads.map((item) => <button className="teacher-card" key={item.id} onClick={() => void resume(item)} disabled={busy}><MessageCircle size={20} /><strong>{item.title}</strong><small>{item.locale}</small></button>)}</div>
        {threads.length === 0 && <p className="teacher-empty">Your saved conversations will appear here.</p>}
      </section>}
      <section><h2>Start new scenario</h2><div className="teacher-card-grid">{scenarios.map((entry) => <button className="teacher-card" key={entry.id} onClick={() => start(entry)}><MessageCircle size={20} /><strong>{entry.title}</strong><small>{entry.locale} · {entry.situation}</small></button>)}</div></section>
    </>}
    {showPhrases && <section><button className="teacher-back" onClick={() => setShowPhrases(false)}><ArrowLeft size={16} /> Back</button><h2>Saved phrases</h2>
      <div className="teacher-messages">{phrases.map((phrase, index) => bubble(phrase, index, phrase.locale))}</div>
      {phrases.length === 0 && <p className="teacher-empty">Save a teacher message to find it here.</p>}
    </section>}
    {scenario && <section className="teacher-chat">
      <div className="teacher-chat-heading"><button className="teacher-back" type="button" onClick={() => { setScenario(null); void refresh().catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'Could not refresh conversations.')) }} disabled={busy || recording}><ArrowLeft size={16} /> Conversations</button><strong>{scenario.title} · {scenario.locale}</strong>
        <button className="teacher-guide-toggle" type="button" onClick={() => setGuides(!guides)} aria-pressed={guides}>{guides ? 'Hide' : 'Show'} guides</button></div>
      <div className="teacher-messages" aria-live="polite">
        {history.length === 0 && <p className="teacher-empty">Say hello or type a message to begin.</p>}
        {history.map((turn, index) => bubble(turn, index, scenario.locale))}
        {busy && <p className="teacher-empty">Your teacher is thinking…</p>}
      </div>
      {pendingPreview && <p className="teacher-message">Your preview is not saved yet. <button type="button" onClick={() => void retryPreviewSave()} disabled={busy}>Retry saving</button></p>}
      <form className="teacher-compose" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) void send(draft.trim()) }}>
        <TeacherRecorder disabled={busy || pendingPreview} onAudio={(audio) => void send(audio)} onError={setMessage} onActiveChange={setRecording} />
        <label className="teacher-input"><span className="teacher-sr-only">Your message</span><input value={draft} maxLength={400} onChange={(event) => setDraft(event.target.value)} placeholder="Type a message…" disabled={busy || recording || pendingPreview} /></label>
        <button className="teacher-send" type="submit" disabled={busy || recording || pendingPreview || !draft.trim()} aria-label="Send message"><Send size={18} /></button>
      </form>
      <p className="teacher-record-hint">Tap the microphone to record, then tap again to send. Recordings are sent for transcription.</p>
    </section>}
  </main>
}
