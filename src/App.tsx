import { useCallback, useEffect, useRef, useState } from 'react'
import type { TouchEvent as ReactTouchEvent } from 'react'
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Ear, Headphones, Heart, Menu, Search, X } from 'lucide-react'
import AccountMenu from './components/AccountMenu'
import AITeacher from './components/AITeacher'
import AudioPractice from './AudioPractice'
import DailyRewardModal from './components/DailyRewardModal'
import DailyStreakIndicator from './components/DailyStreakIndicator'
import TrackSelector from './components/TrackSelector'
import WordCard from './components/WordCard'
import type { LearnerLanguage, PracticeMode, TrackMeta, WordItem } from './types/curriculum'
import { loadTrackWords } from './utils/trackLoader'
import {
  getStreakStats,
  recordPronunciationScore,
  recordWordPracticed,
  type StreakStats,
} from './utils/streak'
import { apiFetch } from './utils/api'
import { getSessionToken } from './utils/authSession'
import { stripDisplayQualifier } from './utils/wordDisplay'
import type { VocabularyItem } from './vocabulary'

interface ProgressState {
  favorites: string[]
  practiced: string[]
  practiceCounts: Record<string, number>
}

const progressStorageKey = 'multi-track-practice-v1'
const learnerLanguageStorageKey = 'learnerLanguage'
const nativeLanguageForSource: Partial<Record<TrackMeta['language'], LearnerLanguage>> = {
  'en-US': 'en',
  'nl-NL': 'nl',
  'zh-HK': 'yue',
}
const vocabularySortModes = ['easy-common', 'most-practiced', 'least-practiced', 'a-z', 'z-a'] as const
type VocabularySortMode = (typeof vocabularySortModes)[number]

const dutchBabyFirstWordOrder = [
  'mama', 'papa', 'appel', 'baby', 'banaan', 'bal', 'water', 'melk', 'eten', 'drinken',
  'hond', 'poes', 'kat', 'auto', 'beer', 'pop', 'boek', 'bed', 'huis', 'ja', 'nee',
  'dag (groet)', 'mijn', 'hand', 'neus', 'oog', 'oor', 'voet', 'jas', 'schoen', 'speelgoed',
]
const dutchBabyFirstWordRank = new Map(dutchBabyFirstWordOrder.map((word, index) => [word, index]))

function firstEasyWord(words: WordItem[], language: TrackMeta['language']): WordItem | undefined {
  if (language === 'nl-NL') {
    const wordsByText = new Map(words.map((word) => [word.word.toLocaleLowerCase('nl-NL'), word]))
    for (const word of dutchBabyFirstWordOrder) {
      const match = wordsByText.get(word)
      if (match) return match
    }
  }
  return words[0]
}

const vocabularySortLabels: Record<VocabularySortMode, string> = {
  'easy-common': 'Easy / common',
  'most-practiced': 'Most practiced',
  'least-practiced': 'Least practiced',
  'a-z': 'A–Z',
  'z-a': 'Z–A',
}

function readProgress(): ProgressState {
  try {
    const stored = JSON.parse(localStorage.getItem(progressStorageKey) || '{}') as Partial<ProgressState>
    const practiceCounts = stored.practiceCounts && typeof stored.practiceCounts === 'object'
      ? Object.fromEntries(
          Object.entries(stored.practiceCounts).filter(
            (entry): entry is [string, number] =>
              typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] > 0,
          ),
        )
      : {}
    return {
      favorites: Array.isArray(stored.favorites) ? stored.favorites : [],
      practiced: Array.isArray(stored.practiced) ? stored.practiced : [],
      practiceCounts,
    }
  } catch {
    return { favorites: [], practiced: [], practiceCounts: {} }
  }
}

function isLearnerLanguage(value: string | null): value is LearnerLanguage {
  return value === 'en' || value === 'nl' || value === 'yue'
}

function readLearnerLanguage(): LearnerLanguage {
  try {
    const stored = localStorage.getItem(learnerLanguageStorageKey)
    return isLearnerLanguage(stored) ? stored : 'en'
  } catch {
    return 'en'
  }
}

function localizedTranslation(word: WordItem, language: LearnerLanguage): string {
  if (word.sourceLang && nativeLanguageForSource[word.sourceLang] === language) return ''
  const translation = word.translations
    ? word.translations[language]
    : word.translation
  return translation.replace(/\s+\/\s+/gu, ' · ')
}

function localizedExample(word: WordItem, language: LearnerLanguage): string {
  if (word.sourceLang && nativeLanguageForSource[word.sourceLang] === language) return ''
  return word.exampleTranslations?.[language] ?? ''
}

function progressKey(word: WordItem): string {
  return `${word.trackId}:${word.id}`
}

function App() {
  const [view, setView] = useState<'flashcards' | 'teacher'>('flashcards')
  const [track, setTrack] = useState<TrackMeta | null>(null)
  const [trackLoadVersion, setTrackLoadVersion] = useState(0)
  const [words, setWords] = useState<WordItem[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [practiceMode, setPracticeMode] = useState<PracticeMode>('word')
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState('All levels')
  const [learnerLanguage, setLearnerLanguage] = useState<LearnerLanguage>(readLearnerLanguage)
  const [learnerLanguageError, setLearnerLanguageError] = useState('')
  const [sortMode, setSortMode] = useState<VocabularySortMode>('easy-common')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [unpracticedOnly, setUnpracticedOnly] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [swipeDirection, setSwipeDirection] = useState<'left' | 'right' | null>(null)
  const [progress, setProgress] = useState<ProgressState>(readProgress)
  const [streakStats, setStreakStats] = useState<StreakStats>(getStreakStats)
  const [rewardOpen, setRewardOpen] = useState(false)
  const [rewardCategory, setRewardCategory] = useState<'toddler' | 'adult'>('adult')
  const touchStartRef = useRef<{ x: number; y: number; currentX: number; currentY: number } | null>(null)
  const swipeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(progressStorageKey, JSON.stringify(progress))
    } catch {
      return
    }
  }, [progress])

  const handleTrackChange = useCallback((nextTrack: TrackMeta) => {
    setMobileMenuOpen(false)
    setTrack(nextTrack)
    setTrackLoadVersion((version) => version + 1)
    setWords([])
    setSelectedId('')
    setPracticeMode('word')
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
        setSelectedId(firstEasyWord(loadedWords, track.language)?.id ?? '')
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
    return () => {
      window.clearInterval(timer)
      if (swipeTimerRef.current !== null) clearTimeout(swipeTimerRef.current)
    }
  }, [])

  const levels = Array.from(new Set(words.map((word) => word.level)))
  const levelTitles = new Map(
    (track?.levels ?? []).map((trackLevel) => [
      trackLevel.code ?? trackLevel.id,
      trackLevel.title,
    ]),
  )
  const search = query.trim().toLowerCase()
  const sourceOrder = new Map(words.map((word, index) => [progressKey(word), index]))
  const collator = new Intl.Collator(track?.language, { sensitivity: 'base', numeric: true })
  const filtered = words.filter((word) => {
    const text = [
      word.word,
      word.phonetic,
      localizedTranslation(word, learnerLanguage),
      word.example,
      localizedExample(word, learnerLanguage),
    ].join(' ').toLowerCase()
    const key = progressKey(word)
    return (
      (!search || text.includes(search)) &&
      (level === 'All levels' || word.level === level) &&
      (!favoritesOnly || progress.favorites.includes(key)) &&
      (!unpracticedOnly || !progress.practiced.includes(key))
    )
  }).sort((first, second) => {
    const firstKey = progressKey(first)
    const secondKey = progressKey(second)
    const sourceOrderDifference = (sourceOrder.get(firstKey) ?? 0) - (sourceOrder.get(secondKey) ?? 0)

    switch (sortMode) {
      case 'most-practiced':
        return (progress.practiceCounts[secondKey] ?? 0) - (progress.practiceCounts[firstKey] ?? 0) ||
          sourceOrderDifference
      case 'least-practiced':
        return (progress.practiceCounts[firstKey] ?? 0) - (progress.practiceCounts[secondKey] ?? 0) ||
          sourceOrderDifference
      case 'a-z':
        return collator.compare(stripDisplayQualifier(first.word), stripDisplayQualifier(second.word)) ||
          sourceOrderDifference
      case 'z-a':
        return collator.compare(stripDisplayQualifier(second.word), stripDisplayQualifier(first.word)) ||
          sourceOrderDifference
      case 'easy-common': {
        if (track?.language === 'nl-NL') {
          const firstRank = dutchBabyFirstWordRank.get(first.word.toLocaleLowerCase('nl-NL'))
          const secondRank = dutchBabyFirstWordRank.get(second.word.toLocaleLowerCase('nl-NL'))
          if (firstRank !== undefined || secondRank !== undefined) {
            return (firstRank ?? Number.POSITIVE_INFINITY) -
              (secondRank ?? Number.POSITIVE_INFINITY) || sourceOrderDifference
          }
        }
        return sourceOrderDifference
      }
    }
  })
  const sortModeIndex = vocabularySortModes.indexOf(sortMode)
  const nextSortMode = vocabularySortModes[(sortModeIndex + 1) % vocabularySortModes.length]!
  const currentSortDescription = sortMode !== 'easy-common'
    ? vocabularySortLabels[sortMode]
    : track?.language === 'nl-NL'
      ? 'Easy / common (baby-first words)'
      : 'Easy / common (track order)'

  const item = words.find((word) => word.id === selectedId) ?? words[0]
  const localizedItem = item
    ? {
        ...item,
        translation: localizedTranslation(item, learnerLanguage),
        ...(item.exampleTranslations
          ? { exampleTranslation: localizedExample(item, learnerLanguage) }
          : {}),
      }
    : undefined
  const activeCategory = item?.category ?? track?.category
  const activeSourceLanguage = item?.sourceLang ?? track?.language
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
        ...(item.audioExample !== undefined ? { audio_example: item.audioExample } : {}),
      }
    : undefined

  function selectItem(id: string) {
    setSelectedId(id)
    setPracticeMode('word')
    setListOpen(false)
  }

  function handleTouchStart(event: ReactTouchEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element) || !event.target.closest('.word-card')) return
    const touch = event.touches[0]
    if (!touch) return
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, currentX: touch.clientX, currentY: touch.clientY }
  }

  function handleTouchMove(event: ReactTouchEvent<HTMLDivElement>) {
    const start = touchStartRef.current
    const touch = event.touches[0]
    if (!start || !touch) return
    start.currentX = touch.clientX
    start.currentY = touch.clientY
  }

  function handleTouchEnd() {
    const start = touchStartRef.current
    touchStartRef.current = null
    if (!start) return

    const dx = start.currentX - start.x
    const dy = start.currentY - start.y
    if (Math.abs(dx) <= 60 || Math.abs(dx) <= Math.abs(dy)) return
    const nextIndex = selectedIndex + (dx < 0 ? 1 : -1)
    if (nextIndex < 0 || nextIndex >= filtered.length) return

    setSwipeDirection(dx < 0 ? 'left' : 'right')
    if (swipeTimerRef.current !== null) clearTimeout(swipeTimerRef.current)
    swipeTimerRef.current = setTimeout(() => setSwipeDirection(null), 260)
    selectItem(filtered[nextIndex]!.id)
  }

  function openVocabularyDrawer() {
    setMobileMenuOpen(false)
    setListOpen(true)
  }

  function changeLearnerLanguage(value: string) {
    if (!isLearnerLanguage(value)) return
    setLearnerLanguage(value)
    setLearnerLanguageError('')
    try {
      localStorage.setItem(learnerLanguageStorageKey, value)
    } catch {
      setLearnerLanguageError('Language changed, but could not save your preference.')
    }
  }

  function toggleProgress(key: 'favorites' | 'practiced', value: string) {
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
    setProgress((previous) => ({
      ...previous,
      practiced: previous.practiced.includes(key)
        ? previous.practiced
        : [...previous.practiced, key],
      practiceCounts: {
        ...previous.practiceCounts,
        [key]: (previous.practiceCounts[key] ?? 0) + 1,
      },
    }))
    if (result.goalJustCompleted) {
      setRewardCategory(item?.category ?? track?.category ?? 'adult')
      setRewardOpen(true)
    }
  }

  const handlePronunciationScore = useCallback((score: number) => {
    setStreakStats(recordPronunciationScore(score))
    void (async () => {
      if (!track || !item || !(await getSessionToken())) return
      const response = await apiFetch('/api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackId: track.id, cardId: item.id, score }),
      })
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null)
        const message = typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
          ? body.error
          : `Progress could not be saved (${response.status}).`
        throw new Error(message)
      }
    })().catch((error: unknown) => console.error('Could not persist pronunciation progress:', error))
  }, [item, track])

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">言</div>
          <div><strong>little by little<span>.</span></strong><small>LANGUAGE PRACTICE</small></div>
        </div>
        <div className={`topbar-right ${mobileMenuOpen ? 'mobile-tools-open' : ''}`}>
          <nav className="practice-view-tabs" aria-label="Practice views">
            <button type="button" aria-current={view === 'flashcards' ? 'page' : undefined} onClick={() => { setView('flashcards'); setMobileMenuOpen(false) }}>Flashcards</button>
            <button type="button" aria-current={view === 'teacher' ? 'page' : undefined} onClick={() => { setView('teacher'); setMobileMenuOpen(false) }}>AI Teacher</button>
          </nav>
          <TrackSelector onTrackChange={handleTrackChange} />
          <label className="track-selector learner-language-selector">
            <span className="track-selector-label">LEARNER LANGUAGE</span>
            <select
              value={learnerLanguage}
              onChange={(event) => changeLearnerLanguage(event.target.value)}
              aria-label="Select learner language"
            >
              <option value="en">English</option>
              <option value="nl">Dutch</option>
              <option value="yue">Cantonese (Hong Kong)</option>
            </select>
            {learnerLanguageError && (
              <span className="track-selector-error" role="alert">{learnerLanguageError}</span>
            )}
          </label>
          <DailyStreakIndicator stats={streakStats} />
          <span className="topbar-divider" />
          <span className="personal-label">YOUR PRACTICE SPACE</span>
          <div className="mobile-tools-actions">
            <button type="button" onClick={openVocabularyDrawer}><BookOpen size={17} /> Vocabulary</button>
          </div>
        </div>
        <AccountMenu />
        <button
          type="button"
          className="mobile-tools-toggle"
          aria-label={mobileMenuOpen ? 'Close practice menu' : 'Open practice menu'}
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          {mobileMenuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
      </header>
      {mobileMenuOpen && <button className="mobile-menu-scrim" aria-label="Close practice menu" onClick={() => setMobileMenuOpen(false)} />}

      {view === 'teacher' && <AITeacher learnerLanguage={learnerLanguage} />}
      <main className="workspace" hidden={view !== 'flashcards'}>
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
            <div className="list-label">
              <span>WORDS · {filtered.length} TOTAL</span>
              <button
                type="button"
                className="vocabulary-sort-control"
                title={`Sort by ${currentSortDescription}. Tap to change.`}
                aria-label={`Sort by ${currentSortDescription}. Tap to switch to ${vocabularySortLabels[nextSortMode]}.`}
                onClick={() => setSortMode(nextSortMode)}
              >
                {vocabularySortLabels[sortMode]} <ChevronDown size={13} />
              </button>
            </div>
            <div className="word-list">
              {filtered.map((word, index) => {
                const key = progressKey(word)
                return (
                  <button key={key} className={`word-row ${item?.id === word.id ? 'selected' : ''}`} onClick={() => selectItem(word.id)}>
                    <span className="row-index">{index + 1}</span>
                    <span className="row-content">
                      <strong>{stripDisplayQualifier(word.word)}</strong>
                      <small lang={learnerLanguage === 'en' ? 'en-US' : learnerLanguage === 'nl' ? 'nl-NL' : 'zh-HK'}>
                        {localizedTranslation(word, learnerLanguage) || word.phonetic}
                      </small>
                    </span>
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
              <span className="entry-number">
                {selectedIndex >= 0 ? `WORD ${selectedIndex + 1}` : '—'} <span>/ {filtered.length}</span>
              </span>
            </div>

            {loading && <p className="track-load-status" role="status">Loading track words…</p>}
            {loadError && (
              <p className="track-load-status track-load-error" role="alert">
                {loadError}{' '}
                <button className="track-retry-button" onClick={() => track && handleTrackChange(track)}>Retry</button>
              </p>
            )}
            {!loading && !loadError && item && track && (
              <div
                className="track-study-card"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onTouchCancel={() => { touchStartRef.current = null }}
              >
                <div className="track-card-toolbar">
                  <span className="card-label"><span className="card-label-dot" /> WORD PRACTICE</span>
                  <button className={`icon-button favorite-button ${isFavorite ? 'favorited' : ''}`} title={isFavorite ? 'Remove from favorites' : 'Add to favorites'} aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={isFavorite} onClick={() => toggleProgress('favorites', itemKey)}>
                    <Heart size={20} fill={isFavorite ? 'currentColor' : 'none'} />
                  </button>
                </div>
                <div
                  key={`${track.id}:${item.id}`}
                  className={`mobile-word-transition ${activeCategory === 'toddler' ? 'mobile-word-transition--toddler' : ''} ${swipeDirection ? `slide-${swipeDirection}` : ''}`}
                >
                  {localizedItem && <WordCard
                    word={localizedItem}
                    category={item.category ?? track.category}
                    learnerLanguage={learnerLanguage}
                    onPracticeTargetChange={setPracticeMode}
                  />}
                  {practiceItem && <AudioPractice
                    key={`audio:${track.id}:${item.id}`}
                    item={practiceItem}
                    mode={practiceMode}
                    lang={activeSourceLanguage ?? track.language}
                    kidsMode={track.id === 'dutch-bak'}
                    toddler={activeCategory === 'toddler'}
                    onPronunciationScore={handlePronunciationScore}
                  />}
                </div>
                <div className="card-footer">
                  <span className="track-language-label">{activeSourceLanguage ?? track.language} · {activeCategory}</span>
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
              <div className="track-info-row"><span>Language</span><strong>{activeSourceLanguage ?? '—'}</strong></div>
              <div className="track-info-row"><span>Level</span><strong>{item?.level ?? '—'}</strong></div>
              <div className="track-info-row"><span>Words</span><strong>{words.length}</strong></div>
            </div>
            <div className="practice-tip">
              <div className="tip-icon"><Ear size={18} /></div>
              <div><strong>Listen, then repeat</strong><p>Use the reference audio, record yourself, and compare your pitch when available.</p></div>
            </div>
            <div className="privacy-note"><Headphones size={15} /><span>Recordings are sent for pronunciation assessment.</span></div>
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
