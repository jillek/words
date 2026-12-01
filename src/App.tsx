import { useEffect, useState } from 'react'
import { AudioLines, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Ear, Eye, EyeOff, Headphones, Heart, Pencil, RotateCcw, Search, X } from 'lucide-react'
import AudioPractice from './AudioPractice'
import { romanize, starterTranslation, syllableTone, translationKey, vocabulary, type Translation } from './vocabulary'

type SavedState = {
  favorites: string[]
  practiced: string[]
  translations: Record<string, Translation>
  selectedId: string
}

const storageKey = 'mandarin-practice-v1'
const emptyState: SavedState = { favorites: [], practiced: [], translations: {}, selectedId: '001' }
const categories = Array.from(new Set(vocabulary.map((item) => item.category)))
const toneNames = ['High and level', 'Rising', 'Low, then rising', 'Falling', 'Light / neutral']
const tonePaths = ['M3 7 L37 7', 'M3 28 L37 7', 'M3 15 Q14 39 22 28 L37 15', 'M3 7 L37 29', 'M3 18 L37 18']

function readSavedState(): SavedState {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '{}') as Partial<SavedState>
    return {
      favorites: Array.isArray(stored.favorites) ? stored.favorites : [],
      practiced: Array.isArray(stored.practiced) ? stored.practiced : [],
      translations: stored.translations && typeof stored.translations === 'object' ? stored.translations : {},
      selectedId: typeof stored.selectedId === 'string' ? stored.selectedId : '001',
    }
  } catch {
    return emptyState
  }
}

function ToneMark({ tone }: { tone: number }) {
  return (
    <svg viewBox="0 0 40 36" aria-hidden="true" className={`tone-line tone-${tone}`}>
      <path d={tonePaths[tone - 1]} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray={tone === 5 ? '3 4' : undefined} />
    </svg>
  )
}

function App() {
  const [saved, setSaved] = useState<SavedState>(readSavedState)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All topics')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [unpracticedOnly, setUnpracticedOnly] = useState(false)
  const [showTranslation, setShowTranslation] = useState(true)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Translation>({ meaning: '', example: '' })
  const [listOpen, setListOpen] = useState(false)

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(saved)) } catch { return }
  }, [saved])

  const search = query.trim().toLowerCase()
  const filtered = vocabulary.filter((entry) => {
    const entryTranslation = saved.translations[translationKey(entry)] ?? starterTranslation(entry)
    const text = `${entry.word} ${entry.example} ${romanize(entry.word)} ${entryTranslation?.meaning ?? ''}`.toLowerCase()
    return (!search || text.includes(search)) && (category === 'All topics' || entry.category === category) && (!favoritesOnly || saved.favorites.includes(entry.id)) && (!unpracticedOnly || !saved.practiced.includes(entry.id))
  })
  const item = vocabulary.find((entry) => entry.id === saved.selectedId) ?? vocabulary[0]
  const selectedIndex = filtered.findIndex((entry) => entry.id === item?.id)
  const translation = item ? saved.translations[translationKey(item)] ?? starterTranslation(item) : undefined
  const pinyinSyllables = item ? romanize(item.word).split(' ') : []
  const isFavorite = item ? saved.favorites.includes(item.id) : false
  const isPracticed = item ? saved.practiced.includes(item.id) : false

  function selectItem(id: string) {
    setSaved((previous) => ({ ...previous, selectedId: id }))
    setEditing(false)
    setListOpen(false)
  }

  function toggleListValue(key: 'favorites' | 'practiced', id: string) {
    setSaved((previous) => ({
      ...previous,
      [key]: previous[key].includes(id) ? previous[key].filter((value) => value !== id) : [...previous[key], id],
    }))
  }

  if (!item) return <main className="empty-app">No vocabulary entries found.</main>

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><div className="brand-mark">言</div><div><strong>little by little<span>.</span></strong><small>LANGUAGE PRACTICE</small></div></div>
        <div className="topbar-right"><div className="language-switch"><span className="language-dot" /> Mandarin <span className="language-arrow">→</span> English</div><span className="topbar-divider" /><span className="personal-label">YOUR PRACTICE SPACE</span></div>
      </header>

      <main className="workspace">
        <section className="page-heading"><div><div className="eyebrow"><span /> YOUR WORDS, YOUR PACE</div><h1>A little practice, every day<span>.</span></h1><p>Make room for a new language, one word at a time.</p></div><div className="heading-progress"><span className="progress-icon"><BookOpen size={19} /></span><div><strong>{saved.practiced.length} <small>/ {vocabulary.length}</small></strong><span>items practiced</span></div></div></section>

        <div className="study-layout">
          <aside className={`word-panel ${listOpen ? 'mobile-open' : ''}`}>
            <div className="panel-heading"><div><span className="section-kicker">YOUR COLLECTION</span><h2>Vocabulary <span>{filtered.length}</span></h2></div><button className="icon-button mobile-close" title="Close vocabulary" aria-label="Close vocabulary" onClick={() => setListOpen(false)}><X size={18} /></button></div>
            <div className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search words or meanings" aria-label="Search vocabulary" />{query && <button className="clear-search" title="Clear search" aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button>}</div>
            <div className="filter-row"><div className="select-wrap"><select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter by topic"><option>All topics</option>{categories.map((name) => <option key={name}>{name}</option>)}</select><ChevronDown size={15} /></div><button className={`filter-heart ${favoritesOnly ? 'active' : ''}`} title={favoritesOnly ? 'Show all words' : 'Show favorites'} aria-label={favoritesOnly ? 'Show all words' : 'Show favorites'} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(!favoritesOnly)}><Heart size={17} fill={favoritesOnly ? 'currentColor' : 'none'} /></button></div>
            <button className={`queue-filter ${unpracticedOnly ? 'active' : ''}`} aria-pressed={unpracticedOnly} onClick={() => setUnpracticedOnly(!unpracticedOnly)}><Check size={14} /> {unpracticedOnly ? 'Showing words to practice' : 'Show words to practice'}</button>
            <div className="list-label"><span>WORDS</span><span>{filtered.length} TOTAL</span></div>
            <div className="word-list">{filtered.map((entry) => {
              const entryTranslation = saved.translations[translationKey(entry)] ?? starterTranslation(entry)
              return <button key={entry.id} className={`word-row ${item.id === entry.id ? 'selected' : ''}`} onClick={() => selectItem(entry.id)}><span className="row-index">{entry.id}</span><span className="row-content"><strong>{entry.word}</strong><small>{showTranslation ? (entryTranslation?.meaning || romanize(entry.word)) : romanize(entry.word)}</small></span>{saved.favorites.includes(entry.id) && <Heart size={14} className="row-heart" fill="currentColor" />}{saved.practiced.includes(entry.id) && <Check size={15} className="row-check" />}</button>
            })}{filtered.length === 0 && <div className="no-results">No words found.<br /><span>Try a different search or topic.</span></div>}</div>
          </aside>

          <section className="practice-column">
            <div className="practice-topline"><button className="mobile-list-button" onClick={() => setListOpen(true)}><BookOpen size={16} /> Vocabulary</button><div className="breadcrumb">MY VOCABULARY <span>/</span> <strong>{item.category}</strong></div><span className="entry-number">{item.id} <span>/ {vocabulary.length}</span></span></div>
            <div className="study-card">
              <div className="study-card-top"><span className="card-label"><span className="card-label-dot" /> {item.example ? 'WORD PRACTICE' : 'SENTENCE PRACTICE'}</span><button className={`icon-button favorite-button ${isFavorite ? 'favorited' : ''}`} title={isFavorite ? 'Remove from favorites' : 'Add to favorites'} aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={isFavorite} onClick={() => toggleListValue('favorites', item.id)}><Heart size={20} fill={isFavorite ? 'currentColor' : 'none'} /></button></div>
              <div className={`word-display ${item.example ? '' : 'sentence-display'}`}><div className="pinyin">{romanize(item.word)}</div><h2 lang="zh-Hans">{item.word}</h2><div className="meaning">{showTranslation ? (translation?.meaning || <span className="missing-translation">Add an English meaning</span>) : <span className="hidden-meaning">Translation hidden</span>}</div><button className="edit-link" onClick={() => { setDraft(translation ?? { meaning: '', example: '' }); setEditing(true) }}><Pencil size={13} /> {translation?.meaning ? 'Edit translation' : 'Add translation'}</button></div>
              <AudioPractice key={item.id} item={item} />
              {item.example && <div className="example-block"><div className="example-heading"><span>IN CONTEXT</span><span className="example-index">EXAMPLE SENTENCE</span></div><p className="example-chinese" lang="zh-Hans">{item.example}</p><p className="example-pinyin">{romanize(item.example)}</p><p className={`example-english ${!translation?.example ? 'missing-translation' : ''}`}>{showTranslation ? (translation?.example || 'Add an English translation for this sentence') : 'Translation hidden'}</p></div>}
              <div className="card-footer"><button className="text-button" onClick={() => setShowTranslation(!showTranslation)}>{showTranslation ? <EyeOff size={16} /> : <Eye size={16} />} {showTranslation ? 'Hide English' : 'Show English'}</button><button className={`mark-button ${isPracticed ? 'marked' : ''}`} onClick={() => toggleListValue('practiced', item.id)}><Check size={16} /> {isPracticed ? 'Practiced' : 'Mark practiced'}</button></div>
            </div>
            <div className="navigation-row"><button onClick={() => selectItem(filtered[selectedIndex - 1]!.id)} disabled={selectedIndex <= 0}><ChevronLeft size={17} /> Previous</button><span>{selectedIndex >= 0 ? `${selectedIndex + 1} of ${filtered.length}` : 'Outside current filter'}</span><button onClick={() => selectItem(filtered[selectedIndex + 1]!.id)} disabled={selectedIndex < 0 || selectedIndex >= filtered.length - 1}>Next word <ChevronRight size={17} /></button></div>
          </section>

          <aside className="insight-column">
            <div className="insight-heading"><div className="insight-icon"><AudioLines size={18} /></div><div><span className="section-kicker">A CLOSER LOOK</span><h2>Sound & tone</h2></div></div>
            <p className="insight-description">Get familiar with how each syllable moves.</p>
            {item.example && <div className="tone-section"><div className="side-label">THIS WORD</div><div className="syllable-list">{pinyinSyllables.map((syllable, index) => {
              const tone = syllableTone(syllable)
              return <div className="syllable" key={`${syllable}-${index}`}><div><strong>{syllable}</strong><span>{tone === 5 ? 'Neutral tone' : `Tone ${tone}`} · {toneNames[tone - 1]}</span></div><ToneMark tone={tone} /></div>
            })}</div><p className="tone-disclaimer">Dictionary tones shown; tones can change in natural speech.</p></div>}
            <div className="tone-key"><div className="side-label">THE FOUR TONES</div><div className="tone-grid">{[1, 2, 3, 4].map((tone) => <div key={tone}><ToneMark tone={tone} /><span>{tone}</span></div>)}</div><p>High, rising, dipping, falling.</p></div>
            <div className="practice-tip"><div className="tip-icon"><Ear size={18} /></div><div><strong>Listen, then repeat</strong><p>Pay attention to the shape of your voice, not just the sounds.</p></div></div>
            <div className="privacy-note"><Headphones size={15} /><span>Your recordings stay on this device.</span></div>
          </aside>
        </div>
        <footer className="app-footer"><span>MADE FOR THE LITTLE MOMENTS</span><span>Progress saved on this device <span className="footer-dot">●</span></span></footer>
      </main>

      {editing && <div className="modal-backdrop" onClick={() => setEditing(false)}><div className="translation-modal" role="dialog" aria-modal="true" aria-labelledby="translation-title" onClick={(event) => event.stopPropagation()}><div className="modal-heading"><div><span className="section-kicker">YOUR NOTES</span><h2 id="translation-title">Edit translation</h2></div><button className="icon-button" title="Close" aria-label="Close" onClick={() => setEditing(false)}><X size={19} /></button></div><p>Add or improve the English for <strong lang="zh-Hans">{item.word}</strong>. Your changes are saved on this device.</p><label>Word meaning<input autoFocus value={draft.meaning} onChange={(event) => setDraft({ ...draft, meaning: event.target.value })} placeholder="e.g. to need" /></label><label>Example translation<textarea value={draft.example} onChange={(event) => setDraft({ ...draft, example: event.target.value })} placeholder="English translation of the example sentence" rows={3} /></label><div className="modal-actions"><button className="text-button" onClick={() => { setSaved((previous) => { const translations = { ...previous.translations }; delete translations[translationKey(item)]; return { ...previous, translations } }); setEditing(false) }}><RotateCcw size={15} /> Reset</button><button className="primary-button" onClick={() => { setSaved((previous) => ({ ...previous, translations: { ...previous.translations, [translationKey(item)]: draft } })); setEditing(false) }}>Save translation</button></div><div className="modal-hint"><CircleHelp size={15} /> Check translations for context and accuracy.</div></div></div>}
    </div>
  )
}

export default App