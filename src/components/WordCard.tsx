import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, SyntheticEvent } from 'react'
import { Pause, Play, Volume2 } from 'lucide-react'
import type { Language, LearnerLanguage, PracticeMode, TrackId, WordItem } from '../types/curriculum'
import { stripDisplayQualifier } from '../utils/wordDisplay'
import ToddlerIllustration from './ToddlerIllustration'
import './WordCard.css'

const trackLanguages: Record<TrackId, Language> = {
  hsk1: 'zh-CN',
  'amsterdamse-schoollijst': 'nl-NL',
  'cantonese-starter': 'zh-HK',
  'english-phonics': 'en-US',
  'business-mandarin': 'zh-CN',
  'mandarin-hsk': 'zh-CN',
  'cantonese-edb': 'zh-HK',
  'dutch-bak': 'nl-NL',
  'mandarin-business': 'zh-CN',
}

interface WordCardProps {
  word: WordItem
  category: 'toddler' | 'adult'
  learnerLanguage: LearnerLanguage
  onPracticeTargetChange: (mode: PracticeMode) => void
}

const learnerLanguageTags: Record<LearnerLanguage, string> = {
  en: 'en',
  nl: 'nl-NL',
  yue: 'zh-HK',
}

function tokenizeSentence(sentence: string, language: Language): string[] {
  if (language.startsWith('zh')) {
    return Array.from(sentence).filter((character) => !/\s/u.test(character))
  }
  return sentence.match(/\S+/gu) ?? []
}

function activeTokenAtProgress(tokens: string[], progress: number): number | null {
  const totalLength = tokens.reduce((total, token) => total + Array.from(token).length, 0)
  if (totalLength === 0) return null

  let position = Math.min(totalLength - 1, Math.max(0, progress) * totalLength)
  for (let index = 0; index < tokens.length; index += 1) {
    position -= Array.from(tokens[index]!).length
    if (position < 0) return index
  }
  return tokens.length - 1
}

export default function WordCard({ word, category, learnerLanguage, onPracticeTargetChange }: WordCardProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const sentenceAudioRef = useRef<HTMLAudioElement>(null)
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pressStateRef = useRef<{
    pointerId: number
    x: number
    y: number
    interactive: boolean
    moved: boolean
    longPressed: boolean
    target: PracticeMode
  } | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isSentencePlaying, setIsSentencePlaying] = useState(false)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [activeSentenceToken, setActiveSentenceToken] = useState<number | null>(null)
  const [audioError, setAudioError] = useState('')
  const isToddler = category === 'toddler'
  const displayWord = stripDisplayQualifier(word.word)
  const audioFile = word.audioFile.replace(/^\/+/, '')
  const audioSrc = `/${audioFile.split('/').map(encodeURIComponent).join('/')}`
  const sentenceAudioFile = word.audioExample !== undefined
    ? word.audioExample.trim()
    : audioFile.replace(/(\.[^./]+)$/, '_sentence$1')
  const sentenceAudioSrc = sentenceAudioFile
    ? `/${sentenceAudioFile.split('/').map(encodeURIComponent).join('/')}`
    : ''
  const hasSentenceAudio = sentenceAudioFile.length > 0
  const language = word.sourceLang ?? trackLanguages[word.trackId]
  const translationLanguage = learnerLanguageTags[learnerLanguage]
  const sentenceTokens = useMemo(() => tokenizeSentence(word.example, language), [language, word.example])

  useEffect(() => {
    const audio = audioRef.current
    const sentenceAudio = sentenceAudioRef.current
    audio?.pause()
    sentenceAudio?.pause()
    if (audio) {
      audio.currentTime = 0
      audio.playbackRate = 1
    }
    if (sentenceAudio) sentenceAudio.currentTime = 0
    setIsPlaying(false)
    setIsSentencePlaying(false)
    setActiveSentenceToken(null)
    setPlaybackRate(1)
    setAudioError('')
  }, [audioSrc, sentenceAudioSrc])

  async function playAtRate(rate: number) {
    const audio = audioRef.current
    if (!audio) return

    onPracticeTargetChange('word')
    setAudioError('')
    sentenceAudioRef.current?.pause()
    setIsSentencePlaying(false)
    setActiveSentenceToken(null)
    if (!audio.paused && audio.playbackRate === rate) {
      audio.pause()
      return
    }

    audio.pause()
    audio.currentTime = 0
    audio.playbackRate = rate
    setPlaybackRate(rate)

    try {
      await audio.play()
    } catch {
      setIsPlaying(false)
      setAudioError('Reference audio could not be played.')
    }
  }

  async function playSentence() {
    onPracticeTargetChange('sentence')
    const audio = sentenceAudioRef.current
    if (!audio) return

    setAudioError('')
    audioRef.current?.pause()
    setIsPlaying(false)
    if (!audio.paused) {
      audio.pause()
      return
    }

    audio.currentTime = 0
    audio.playbackRate = 1
    setActiveSentenceToken(0)
    try {
      await audio.play()
    } catch {
      setIsSentencePlaying(false)
      setAudioError('Example sentence audio could not be played.')
    }
  }

  function clearPressTimer() {
    if (pressTimerRef.current !== null) {
      clearTimeout(pressTimerRef.current)
      pressTimerRef.current = null
    }
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return
    const target = event.target
    const element = target instanceof Element ? target : null
    const interactive = Boolean(element?.closest('button, a, summary, input, select, audio'))
    const press = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      interactive,
      moved: false,
      longPressed: false,
      target: element?.closest('.word-card-example') ? 'sentence' as const : 'word' as const,
    }
    pressStateRef.current = press
    if (interactive) return

    pressTimerRef.current = setTimeout(() => {
      if (pressStateRef.current !== press || press.moved) return
      press.longPressed = true
      if (press.target === 'sentence') void playSentence()
      else void playAtRate(0.75)
      try {
        if ('vibrate' in navigator) navigator.vibrate(15)
      } catch {
        // Haptics are optional and may be blocked by the browser.
      }
    }, 500)
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    const press = pressStateRef.current
    if (!press || press.pointerId !== event.pointerId || press.interactive || press.moved) return
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) {
      press.moved = true
      clearPressTimer()
    }
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLElement>) {
    const press = pressStateRef.current
    if (!press || press.pointerId !== event.pointerId) return
    clearPressTimer()
    pressStateRef.current = null
    if (press.interactive || press.moved || press.longPressed) return
    if (press.target === 'sentence') void playSentence()
    else void playAtRate(1)
  }

  function cancelPointerPress() {
    clearPressTimer()
    pressStateRef.current = null
  }

  function updateSentenceHighlight(event: SyntheticEvent<HTMLAudioElement>) {
    const { currentTime, duration } = event.currentTarget
    if (!Number.isFinite(duration) || duration <= 0) return
    setActiveSentenceToken(activeTokenAtProgress(sentenceTokens, currentTime / duration))
  }

  return (
    <article
      className={`word-card ${isToddler ? 'word-card--toddler' : 'word-card--adult'}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={cancelPointerPress}
      onPointerLeave={cancelPointerPress}
      onContextMenu={(event) => event.preventDefault()}
    >
      {isToddler && (
        <ToddlerIllustration
          word={word.word}
          translation={word.translation}
          language={language}
          onPlayWord={() => void playAtRate(1)}
        />
      )}

      <div className="word-card-content">
        {category === 'adult' && <span className="word-card-level">{word.level}</span>}
        <h2 className="word-card-word" lang={language}>
          {displayWord}
        </h2>
        {word.phonetic && <p className="word-card-phonetic" lang={language}>{word.phonetic}</p>}
        {word.translation && <p className="word-card-translation" lang={translationLanguage}>{word.translation}</p>}

        <div className={`word-card-controls ${isToddler ? 'word-card-controls--toddler' : ''}`}>
          <button
            type="button"
            className={isToddler ? 'word-card-listen word-card-listen--large' : 'word-card-listen'}
            onClick={() => playAtRate(1)}
            aria-label={isPlaying && playbackRate === 1 ? 'Pause reference audio' : 'Play reference audio'}
            aria-pressed={isPlaying && playbackRate === 1}
          >
            {isPlaying && playbackRate === 1 ? <Pause aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
            <span>{isToddler ? 'Listen' : 'Play audio'}</span>
          </button>
          {category === 'adult' && (
            <button
              type="button"
              className="word-card-slow"
              onClick={() => playAtRate(0.75)}
              aria-label={isPlaying && playbackRate === 0.75 ? 'Pause slow reference audio' : 'Play reference audio at 0.75 speed'}
              aria-pressed={isPlaying && playbackRate === 0.75}
            >
              {isPlaying && playbackRate === 0.75 ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
              <span>0.75× speed</span>
            </button>
          )}
        </div>

        {word.example && isToddler && (
          <div className="word-card-example word-card-example--toddler">
            <div className="word-card-example-heading">
              <span>Example</span>
              {hasSentenceAudio && (
                <button
                  type="button"
                  className="word-card-example-play"
                  onClick={() => void playSentence()}
                  aria-label={isSentencePlaying ? 'Pause example sentence' : 'Play example sentence'}
                >
                  {isSentencePlaying ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                </button>
              )}
            </div>
            <p className="word-card-karaoke" lang={language}>
              {sentenceTokens.map((token, index) => (
                <span key={`${index}:${token}`} className={index === activeSentenceToken ? 'is-active' : ''}>
                  {token}{language.startsWith('zh') ? '' : ' '}
                </span>
              ))}
            </p>
            {word.exampleTranslation && (
              <p className="word-card-example-translation" lang={translationLanguage}>{word.exampleTranslation}</p>
            )}
          </div>
        )}

        {word.example && !isToddler && (
          <details className="word-card-example" aria-label="Example sentence">
            <summary onClick={() => void playSentence()}>Example sentence</summary>
            {hasSentenceAudio && (
              <button
                type="button"
                className="word-card-example-play"
                onClick={() => void playSentence()}
                aria-label={isSentencePlaying ? 'Pause example sentence' : 'Play example sentence'}
              >
                {isSentencePlaying ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                <span>Listen to sentence</span>
              </button>
            )}
            <p className="word-card-karaoke" lang={language}>
              {sentenceTokens.map((token, index) => (
                <span key={`${index}:${token}`} className={index === activeSentenceToken ? 'is-active' : ''}>
                  {token}{language.startsWith('zh') ? '' : ' '}
                </span>
              ))}
            </p>
            {word.exampleTranslation && (
              <p className="word-card-example-translation" lang={translationLanguage}>{word.exampleTranslation}</p>
            )}
          </details>
        )}

        {audioError && <p className="word-card-error" role="alert">{audioError}</p>}
      </div>

      <audio
        ref={audioRef}
        src={audioSrc}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={(event) => {
          event.currentTarget.playbackRate = 1
          setPlaybackRate(1)
          setIsPlaying(false)
        }}
        onError={() => {
          setIsPlaying(false)
          setAudioError('Reference audio could not be loaded.')
        }}
      />
      {word.example && hasSentenceAudio && <audio
        ref={sentenceAudioRef}
        src={sentenceAudioSrc}
        preload="none"
        onPlay={() => setIsSentencePlaying(true)}
        onPause={() => setIsSentencePlaying(false)}
        onTimeUpdate={updateSentenceHighlight}
        onEnded={() => {
          setIsSentencePlaying(false)
          setActiveSentenceToken(null)
        }}
        onError={() => {
          setIsSentencePlaying(false)
          setAudioError('Example sentence audio could not be loaded.')
        }}
      />}
      {isPlaying && playbackRate === 0.75 && <span className="word-card-slow-indicator" aria-live="polite">🐌 Slow audio</span>}
    </article>
  )
}
