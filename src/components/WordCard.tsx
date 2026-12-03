import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Volume2 } from 'lucide-react'
import type { Language, TrackId, WordItem } from '../types/curriculum'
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
}

export default function WordCard({ word, category }: WordCardProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [audioError, setAudioError] = useState('')
  const isToddler = category === 'toddler'
  const displayWord = stripDisplayQualifier(word.word)
  const audioSrc = `/${word.audioFile.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')}`
  const language = trackLanguages[word.trackId]

  useEffect(() => {
    const audio = audioRef.current
    audio?.pause()
    if (audio) {
      audio.currentTime = 0
      audio.playbackRate = 1
    }
    setIsPlaying(false)
    setPlaybackRate(1)
    setAudioError('')
  }, [audioSrc])

  async function playAtRate(rate: number) {
    const audio = audioRef.current
    if (!audio) return

    setAudioError('')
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

  return (
    <article
      className={`word-card ${isToddler ? 'word-card--toddler' : 'word-card--adult'}`}
    >
      {isToddler && (
        <ToddlerIllustration
          word={word.word}
          translation={word.translation}
          language={language}
        />
      )}

      <div className="word-card-content">
        {category === 'adult' && <span className="word-card-level">{word.level}</span>}
        <h2 className="word-card-word" lang={language}>
          {displayWord}
        </h2>
        {word.phonetic && <p className="word-card-phonetic" lang={language}>{word.phonetic}</p>}
        {word.translation && <p className="word-card-translation">{word.translation}</p>}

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
            <span>Example</span>
            <p lang={language}>{word.example}</p>
          </div>
        )}

        {word.example && !isToddler && (
          <details className="word-card-example" aria-label="Example sentence">
            <summary>Example sentence</summary>
            <p lang={language}>{word.example}</p>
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
    </article>
  )
}
