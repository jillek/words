import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Ear, Headphones, Heart, Search, X } from 'lucide-react'
import AudioPractice from './AudioPractice'
import DailyRewardModal from './components/DailyRewardModal'
import DailyStreakIndicator from './components/DailyStreakIndicator'
import TrackSelector from './components/TrackSelector'
import WordCard from './components/WordCard'
import type { TrackMeta, WordItem } from './types/curriculum'
import { loadTrackWords } from './utils/trackLoader'
import {
  getStreakStats,
  recordPronunciationScore,
  recordWordPracticed,
  type StreakStats,
} from './utils/streak'
import { stripDisplayQualifier } from './utils/wordDisplay'
import type { VocabularyItem } from './vocabulary'

interface ProgressState {
  favorites: string[]
  practiced: string[]
}

const progressStorageKey = 'multi-track-practice-v1'

function readProgress(): ProgressState {
  try {
    const stored = JSON.parse(localStorage.getItem(progressStorageKey) || '{}') as Partial<ProgressState>
    return {
      favorites: Array.isArray(stored.favorites) ? stored.favorites : [],
      practiced: Array.isArray(stored.practiced) ? stored.practiced : [],
    }
  } catch {
    return { favorites: [], practiced: [] }
  }
}

function progressKey(word: WordItem): string {
  return `${word.trackId}:${word.id}`
}

function App() {
  const [track, setTrack] = useState<TrackMeta | null>(null)
  const [trackLoadVersion, setTrackLoadVersion] = useState(0)
  const [words, setWords] = useState<WordItem[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState('All levels')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [unpracticedOnly, setUnpracticedOnly] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [progress, setProgress] = useState<ProgressState>(readProgress)
  const [streakStats, setStreakStats] = useState<StreakStats>(getStreakStats)
  const [rewardOpen, setRewardOpen] = useState(false)
  const [rewardCategory, setRewardCategory] = useState<'toddler' | 'adult'>('adult')

  useEffect(() => {
    try {
      localStorage.setItem(progressStorageKey, JSON.stringify(progress))
    } catch {
      return
    }
  }, [progress])

  const handleTrackChange = useCallback((nextTrack: TrackMeta) => {
    setTrack(nextTrack)
    setTrackLoadVersion((version) => version + 1)
    setWords([])
    setSelectedId('')
    setQuery('')
    setLevel('All levels')
    setLoadError('')
    setLoading(true)
  }, [])

  useEffect(() => {
    if (!track) return
    let active = true

    loadTrackWords(track)
      .then((loadedWords) => {
        if (!active) return
        setWords(loadedWords)
        setSelectedId(loadedWords[0]?.id ?? '')
      })
      .catch((error: unknown) => {
        if (!active) return
        setLoadError(error instanceof Error ? error.message : 'The selected track could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [track, trackLoadVersion])

  useEffect(() => {
    const refreshStreak = () => setStreakStats(getStreakStats())
    const timer = window.setInterval(refreshStreak, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const levels = Array.from(new Set(words.map((word) => word.level)))
  const levelTitles = new Map(
    (track?.levels ?? []).map((trackLevel) => [
      trackLevel.code ?? trackLevel.id,
      trackLevel.title,
    ]),
  )
  const search = query.trim().toLowerCase()
  const filtered = words.filter((word) => {
    const text = `${word.word} ${word.phonetic} ${word.translation} ${word.example}`.toLowerCase()
    const key = progressKey(word)
    return (
      (!search || text.includes(search)) &&
      (level === 'All levels' || word.level === level) &&
      (!favoritesOnly || progress.favorites.includes(key)) &&
      (!unpracticedOnly || !progress.practiced.includes(key))
    )
  })

  const item = words.find((word) => word.id === selectedId) ?? words[0]
  const activeCategory = item?.category ?? track?.category
  const selectedIndex = item ? filtered.findIndex((word) => word.id === item.id) : -1
  const itemKey = item ? progressKey(item) : ''
  const isFavorite = Boolean(item && progress.favorites.includes(itemKey))
  const isPracticed = Boolean(item && progress.practiced.includes(itemKey))
  const practicedCount = track
    ? words.filter((word) => progress.practiced.includes(progressKey(word))).length
    : 0

  const practiceItem: VocabularyItem | undefined = item
    ? {
        id: item.id,
        word: stripDisplayQualifier(item.word),
        example: item.example,
        category: item.level,
        audio_file: item.audioFile,
        status: '',
      }
    : undefined

  function selectItem(id: string) {
    setSelectedId(id)
    setListOpen(false)
  }

  function toggleProgress(key: keyof ProgressState, value: string) {
    setProgress((previous) => ({
      ...previous,
      [key]: previous[key].includes(value)
        ? previous[key].filter((savedValue) => savedValue !== value)
        : [...previous[key], value],
    }))
  }

  function markWordPracticed(key: string) {
    const result = recordWordPracticed(key)
    setStreakStats(result.stats)
    setProgress((previous) => previous.practiced.includes(key)
      ? previous
      : { ...previous, practiced: [...previous.practiced, key] })
    if (result.goalJustCompleted) {
      setRewardCategory(item?.category ?? track?.category ?? 'adult')
      setRewardOpen(true)
    }
  }

  const handlePronunciationScore = useCallback((score: number) => {
    setStreakStats(recordPronunciationScore(score))
  }, [])

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">言</div>
          <div><strong>little by little<span>.</span></strong><small>LANGUAGE PRACTICE</small></div>
        </div>
        <div className="topbar-right">
          <TrackSelector onTrackChange={handleTrackChange} />
          <DailyStreakIndicator stats={streakStats} />
          <span className="topbar-divider" />
          <span className="personal-label">YOUR PRACTICE SPACE</span>
        </div>
      </header>

      <main className="workspace">
        <section className="page-heading">
          <div>
            <div className="eyebrow"><span /> YOUR WORDS, YOUR PACE</div>
            <h1>{track?.title ?? 'Choose a learning track'}<span>.</span></h1>
            <p>{track?.description ?? 'Choose a track to load its vocabulary and start practicing.'}</p>
          </div>
          <div className="heading-progress">
            <span className="progress-icon"><BookOpen size={19} /></span>
            <div>
              <strong>{practicedCount} <small>/ {words.length}</small></strong>
              <span>items practiced</span>
            </div>
          </div>
        </section>

        <div className="study-layout">
          <aside className={`word-panel ${listOpen ? 'mobile-open' : ''}`}>
            <div className="panel-heading">
              <div><span className="section-kicker">YOUR COLLECTION</span><h2>Vocabulary <span>{filtered.length}</span></h2></div>
              <button className="icon-button mobile-close" title="Close vocabulary" aria-label="Close vocabulary" onClick={() => setListOpen(false)}><X size={18} /></button>
            </div>
            <div className="search-box">
              <Search size={17} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search words or meanings" aria-label="Search vocabulary" />
              {query && <button className="clear-search" title="Clear search" aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button>}
            </div>
            <div className="filter-row">
              <div className="select-wrap">
                <select value={level} onChange={(event) => setLevel(event.target.value)} aria-label="Filter by level">
                  <option>All levels</option>
                  {levels.map((wordLevel) => <option key={wordLevel} value={wordLevel}>{levelTitles.get(wordLevel) ?? wordLevel}</option>)}
                </select>
                <ChevronDown size={15} />
              </div>
              <button className={`filter-heart ${favoritesOnly ? 'active' : ''}`} title={favoritesOnly ? 'Show all words' : 'Show favorites'} aria-label={favoritesOnly ? 'Show all words' : 'Show favorites'} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(!favoritesOnly)}>
                <Heart size={17} fill={favoritesOnly ? 'currentColor' : 'none'} />
              </button>
            </div>
            <button className={`queue-filter ${unpracticedOnly ? 'active' : ''}`} aria-pressed={unpracticedOnly} onClick={() => setUnpracticedOnly(!unpracticedOnly)}>
              <Check size={14} /> {unpracticedOnly ? 'Showing words to practice' : 'Show words to practice'}
            </button>
            <div className="list-label"><span>WORDS</span><span>{filtered.length} TOTAL</span></div>
            <div className="word-list">
              {filtered.map((word) => {
                const key = progressKey(word)
                return (
                  <button key={key} className={`word-row ${item?.id === word.id ? 'selected' : ''}`} onClick={() => selectItem(word.id)}>
                    <span className="row-index">{word.id}</span>
                    <span className="row-content"><strong>{stripDisplayQualifier(word.word)}</strong><small>{word.translation || word.phonetic}</small></span>
                    {progress.favorites.includes(key) && <Heart size={14} className="row-heart" fill="currentColor" />}
                    {progress.practiced.includes(key) && <Check size={15} className="row-check" />}
                  </button>
                )
              })}
              {!loading && filtered.length === 0 && (
                <div className="no-results">
                  {loadError ? 'Track could not be loaded.' : 'No words found.'}
                  <br /><span>{loadError || 'Try a different search or level.'}</span>
                </div>
              )}
            </div>
          </aside>

          <section className="practice-column">
            <div className="practice-topline">
              <button className="mobile-list-button" onClick={() => setListOpen(true)}><BookOpen size={16} /> Vocabulary</button>
              <div className="breadcrumb">{track?.title.toUpperCase() ?? 'LEARNING TRACK'} <span>/</span> <strong>{item?.level ?? '—'}</strong></div>
              <span className="entry-number">{item?.id ?? '—'} <span>/ {words.length}</span></span>
            </div>

            {loading && <p className="track-load-status" role="status">Loading track words…</p>}
            {loadError && (
              <p className="track-load-status track-load-error" role="alert">
                {loadError}{' '}
                <button className="track-retry-button" onClick={() => track && handleTrackChange(track)}>Retry</button>
              </p>
            )}
            {!loading && !loadError && item && track && (
              <div className="track-study-card">
                <div className="track-card-toolbar">
                  <span className="card-label"><span className="card-label-dot" /> WORD PRACTICE</span>
                  <button className={`icon-button favorite-button ${isFavorite ? 'favorited' : ''}`} title={isFavorite ? 'Remove from favorites' : 'Add to favorites'} aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={isFavorite} onClick={() => toggleProgress('favorites', itemKey)}>
                    <Heart size={20} fill={isFavorite ? 'currentColor' : 'none'} />
                  </button>
                </div>
                <WordCard key={`${track.id}:${item.id}`} word={item} category={item.category ?? track.category} />
                {practiceItem && <AudioPractice
                  key={`audio:${track.id}:${item.id}`}
                  item={practiceItem}
                  lang={track.language}
                  category={item.category ?? track.category}
                  onPronunciationScore={handlePronunciationScore}
                />}
                <div className="card-footer">
                  <span className="track-language-label">{track.language} · {activeCategory}</span>
                  <button className={`mark-button ${isPracticed ? 'marked' : ''}`} onClick={() => markWordPracticed(itemKey)}>
                    <Check size={16} /> {isPracticed ? 'Practice again' : 'Mark practiced'}
                  </button>
                </div>
              </div>
            )}
            {!loading && !loadError && !item && <div className="empty-app">This track has no vocabulary entries.</div>}

            <div className="navigation-row">
              <button onClick={() => selectItem(filtered[selectedIndex - 1]!.id)} disabled={selectedIndex <= 0}><ChevronLeft size={17} /> Previous</button>
              <span>{selectedIndex >= 0 ? `${selectedIndex + 1} of ${filtered.length}` : item ? 'Outside current filter' : '—'}</span>
              <button onClick={() => selectItem(filtered[selectedIndex + 1]!.id)} disabled={selectedIndex < 0 || selectedIndex >= filtered.length - 1}>Next word <ChevronRight size={17} /></button>
            </div>
          </section>

          <aside className="insight-column">
            <div className="insight-heading">
              <div className="insight-icon"><Headphones size={18} /></div>
              <div><span className="section-kicker">A CLOSER LOOK</span><h2>Practice tips</h2></div>
            </div>
            <p className="insight-description">{track?.description ?? 'Select a track to see its practice details.'}</p>
            <div className="track-info-block">
              <div className="side-label">TRACK DETAILS</div>
              <div className="track-info-row"><span>Language</span><strong>{track?.language ?? '—'}</strong></div>
              <div className="track-info-row"><span>Level</span><strong>{item?.level ?? '—'}</strong></div>
              <div className="track-info-row"><span>Words</span><strong>{words.length}</strong></div>
            </div>
            <div className="practice-tip">
              <div className="tip-icon"><Ear size={18} /></div>
              <div><strong>Listen, then repeat</strong><p>Use the reference audio, record yourself, and compare your pitch when available.</p></div>
            </div>
            <div className="privacy-note"><Headphones size={15} /><span>Your recordings stay on this device.</span></div>
          </aside>
        </div>

        <footer className="app-footer"><span>MADE FOR THE LITTLE MOMENTS</span><span>Progress saved on this device <span className="footer-dot">●</span></span></footer>
      </main>
      <DailyRewardModal
        open={rewardOpen}
        category={rewardCategory}
        stats={streakStats}
        onClose={() => setRewardOpen(false)}
      />
    </div>
  )
}

export default App
