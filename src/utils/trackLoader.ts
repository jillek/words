import type { LearnerLanguage, TrackId, TrackLevel, TrackMeta, WordItem } from '../types/curriculum'

export const AVAILABLE_TRACKS: TrackMeta[] = [
  {
    id: 'dutch-bak',
    title: 'Basiswoordenlijst Amsterdamse Kleuters (BAK)',
    description: 'Dutch vocabulary for toddlers and kindergarten learners.',
    language: 'nl-NL',
    category: 'toddler',
    levels: [
      { id: 'groep1_basis', title: 'Groep 1 Basis', file: 'dutch_bak/peuters_kleuters_multilang.csv', code: 'Groep 1 Basis' },
      { id: 'groep1_uitbreiding', title: 'Groep 1 Uitbreiding', file: 'dutch_bak/peuters_kleuters_multilang.csv', code: 'Groep 1 Uitbreiding' },
      { id: 'groep2_basis', title: 'Groep 2 Basis', file: 'dutch_bak/peuters_kleuters_multilang.csv', code: 'Groep 2 Basis' },
      { id: 'groep2_uitbreiding', title: 'Groep 2 Uitbreiding', file: 'dutch_bak/peuters_kleuters_multilang.csv', code: 'Groep 2 Uitbreiding' },
    ],
  },
  {
    id: 'mandarin-hsk',
    title: 'Mandarin HSK 1-3',
    description: 'Mandarin vocabulary organized by HSK level.',
    language: 'zh-CN',
    category: 'adult',
    levels: [
      { id: 'hsk1', title: 'HSK 1 (Beginner)', file: 'mandarin/hsk1-3_multilang.csv', code: 'HSK1' },
      { id: 'hsk2', title: 'HSK 2 (Elementary)', file: 'mandarin/hsk1-3_multilang.csv', code: 'HSK2' },
      { id: 'hsk3', title: 'HSK 3 (Intermediate)', file: 'mandarin/hsk1-3_multilang.csv', code: 'HSK3' },
    ],
  },
  {
    id: 'cantonese-starter',
    title: 'Cantonese Starter',
    description: 'A beginner vocabulary track for Cantonese learners.',
    language: 'zh-HK',
    category: 'adult',
    csvPath: 'tracks/cantonese-starter.csv',
  },
  {
    id: 'english-phonics',
    title: 'English Phonics',
    description: 'English sounds and first words for young learners.',
    language: 'en-US',
    category: 'toddler',
    csvPath: 'tracks/english-phonics.csv',
  },
  {
    id: 'mandarin-business',
    title: 'Mandarin Project, Engineering & Grooming Vocabulary',
    description: 'Project, engineering, and grooming vocabulary.',
    language: 'zh-CN',
    category: 'adult',
    levels: [
      {
        id: 'all',
        title: 'Full Vocabulary',
        file: 'mandarin/grooming_beauty_multilang_v2.csv',
        code: 'All',
      },
    ],
  },
]

function parseCsvLine(line: string, lineNumber: number): string[] {
  const fields: string[] = []
  let field = ''
  let quoted = false

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]!

    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        field += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (character === ',' && !quoted) {
      fields.push(field.trim())
      field = ''
    } else {
      field += character
    }
  }

  if (quoted) {
    throw new Error(`CSV line ${lineNumber} has an unterminated quoted field`)
  }

  fields.push(field.trim())
  return fields
}

export function parseTrackCsv(csv: string, trackId: TrackId): WordItem[] {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim())
  if (lines.length < 2) {
    throw new Error('Track CSV must contain a header and at least one word')
  }

  const headers = parseCsvLine(lines[0]!, 1).map((header) =>
    header.toLowerCase().replace(/[_\s-]/g, ''),
  )
  const columnIndex = (names: string[]) =>
    headers.findIndex((header) => names.includes(header))
  const requiredColumns = {
    id: columnIndex(['id']),
    word: columnIndex(['word']),
    phonetic: columnIndex(['phonetic', 'romanization']),
    translation: columnIndex(['translation', 'meaning', 'transen']),
    audioFile: columnIndex(['audiofile', 'audio', 'audioword']),
    level: columnIndex(['level']),
  }
  const iconIndex = columnIndex(['icon'])
  const categoryIndex = columnIndex(['category'])
  const multilingualColumns = {
    sourceLang: columnIndex(['sourcelang']),
    example: columnIndex(['example', 'examplesentence']),
    translationEn: columnIndex(['transen']),
    translationNl: columnIndex(['transnl']),
    translationYue: columnIndex(['transyue']),
    exampleTranslationEn: columnIndex(['exampleen']),
    exampleTranslationNl: columnIndex(['examplenl']),
    exampleTranslationYue: columnIndex(['exampleyue']),
    icon: iconIndex,
    category: categoryIndex,
    audioExample: columnIndex(['audioexample']),
  }
  const isMultilingual = multilingualColumns.sourceLang >= 0 ||
    multilingualColumns.translationEn >= 0 ||
    multilingualColumns.translationNl >= 0 ||
    multilingualColumns.translationYue >= 0 ||
    multilingualColumns.exampleTranslationEn >= 0 ||
    multilingualColumns.exampleTranslationNl >= 0 ||
    multilingualColumns.exampleTranslationYue >= 0 ||
    multilingualColumns.audioExample >= 0

  const missingColumns = Object.entries(requiredColumns)
    .filter(([, index]) => index === -1)
    .map(([name]) => name)
  if (isMultilingual) {
    const multilingualColumnNames: Record<keyof typeof multilingualColumns, string> = {
      sourceLang: 'source_lang',
      example: 'example',
      translationEn: 'trans_en',
      translationNl: 'trans_nl',
      translationYue: 'trans_yue',
      exampleTranslationEn: 'example_en',
      exampleTranslationNl: 'example_nl',
      exampleTranslationYue: 'example_yue',
      icon: 'icon',
      category: 'category',
      audioExample: 'audio_example',
    }
    missingColumns.push(
      ...Object.entries(multilingualColumns)
        .filter(([, index]) => index === -1)
        .map(([name]) => multilingualColumnNames[name as keyof typeof multilingualColumns]),
    )
  }
  if (missingColumns.length) {
    throw new Error(`Track CSV is missing required columns: ${missingColumns.join(', ')}`)
  }

  const rows = lines.slice(1).map((line, index) => {
    const values = parseCsvLine(line, index + 2)
    const value = (column: number) => values[column] ?? ''
    const sourceLangValue = multilingualColumns.sourceLang >= 0
      ? value(multilingualColumns.sourceLang)
      : undefined
    if (sourceLangValue !== undefined && !isLanguage(sourceLangValue)) {
      throw new Error(`Track CSV line ${index + 2} has an unsupported source_lang`)
    }
    const translations: Record<LearnerLanguage, string> | undefined = isMultilingual
      ? {
          en: value(multilingualColumns.translationEn),
          nl: value(multilingualColumns.translationNl),
          yue: value(multilingualColumns.translationYue),
        }
      : undefined
    const exampleTranslations: Record<LearnerLanguage, string> | undefined = isMultilingual
      ? {
          en: value(multilingualColumns.exampleTranslationEn),
          nl: value(multilingualColumns.exampleTranslationNl),
          yue: value(multilingualColumns.exampleTranslationYue),
        }
      : undefined
    const item: WordItem = {
      id: value(requiredColumns.id),
      word: value(requiredColumns.word),
      phonetic: value(requiredColumns.phonetic),
      translation: value(requiredColumns.translation),
      example: value(multilingualColumns.example >= 0
        ? multilingualColumns.example
        : columnIndex(['example', 'examplesentence'])),
      audioFile: value(requiredColumns.audioFile),
      trackId,
      level: value(requiredColumns.level),
      ...(sourceLangValue !== undefined ? { sourceLang: sourceLangValue } : {}),
      ...(translations ? { translations } : {}),
      ...(exampleTranslations ? { exampleTranslations } : {}),
      ...(isMultilingual ? { audioExample: value(multilingualColumns.audioExample) } : {}),
      ...(iconIndex >= 0 && value(iconIndex) ? { icon: value(iconIndex) } : {}),
      ...(categoryIndex >= 0 &&
      (value(categoryIndex) === 'toddler' || value(categoryIndex) === 'adult')
        ? { category: value(categoryIndex) as 'toddler' | 'adult' }
        : {}),
    }

    if (!item.id || !item.word || !item.audioFile || !item.level) {
      throw new Error(`Track CSV line ${index + 2} needs id, word, audioFile, and level values`)
    }
    return item
  })

  return rows
}

function isTrackId(value: unknown): value is TrackId {
  return (
    value === 'hsk1' ||
    value === 'amsterdamse-schoollijst' ||
    value === 'cantonese-starter' ||
    value === 'english-phonics' ||
    value === 'business-mandarin' ||
    value === 'mandarin-hsk' ||
    value === 'cantonese-edb' ||
    value === 'dutch-bak' ||
    value === 'mandarin-business'
  )
}

function isLanguage(value: unknown): value is TrackMeta['language'] {
  return value === 'zh-CN' || value === 'zh-HK' || value === 'nl-NL' || value === 'en-US'
}

function isTrackLevel(value: unknown): value is TrackLevel {
  if (!value || typeof value !== 'object') return false
  const level = value as Record<string, unknown>
  return (
    typeof level.id === 'string' &&
    typeof level.title === 'string' &&
    typeof level.file === 'string' &&
    (level.code === undefined || typeof level.code === 'string') &&
    (level.category === undefined ||
      level.category === 'toddler' ||
      level.category === 'adult')
  )
}

function parseManifestTrack(value: unknown): TrackMeta {
  if (!value || typeof value !== 'object') {
    throw new Error('Track manifest contains an invalid track')
  }
  const track = value as Record<string, unknown>
  if (
    !isTrackId(track.id) ||
    typeof track.title !== 'string' ||
    typeof track.description !== 'string' ||
    !isLanguage(track.language) ||
    (track.category !== 'toddler' && track.category !== 'adult')
  ) {
    throw new Error('Track manifest contains incomplete track metadata')
  }
  const rawLevels = track.levels
  if (!Array.isArray(rawLevels) || !rawLevels.every(isTrackLevel)) {
    throw new Error(`Track manifest entry "${track.id}" has invalid levels`)
  }
  return {
    id: track.id,
    title: track.title,
    description: track.description,
    language: track.language,
    category: track.category,
    levels: rawLevels,
  }
}

export async function loadAvailableTracks(): Promise<TrackMeta[]> {
  const response = await fetch(`${import.meta.env.BASE_URL}tracks/manifest.json`, {
    cache: 'no-cache',
  })
  if (!response.ok) {
    throw new Error(`Could not load track manifest (${response.status} ${response.statusText})`)
  }
  const manifest: unknown = await response.json()
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    !Array.isArray((manifest as Record<string, unknown>).tracks)
  ) {
    throw new Error('Track manifest must contain a tracks array')
  }
  const tracks = (manifest as { tracks: unknown[] }).tracks.map(parseManifestTrack)
  if (!tracks.length) throw new Error('Track manifest contains no tracks')
  return tracks
}

async function loadTrackCsv(path: string, title: string): Promise<string> {
  const response = await fetch(`${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`, {
    cache: 'no-cache',
  })
  if (!response.ok) {
    throw new Error(`Could not load "${title}" CSV (${response.status} ${response.statusText})`)
  }
  return response.text()
}

export async function loadTrackWords(trackMeta: TrackMeta): Promise<WordItem[]> {
  if (trackMeta.levels?.length) {
    const csvRequests = new Map<string, Promise<string>>()
    const csvFiles = await Promise.all(
      trackMeta.levels.map((level) => {
        let csvRequest = csvRequests.get(level.file)
        if (!csvRequest) {
          csvRequest = loadTrackCsv(
            `tracks/${level.file}`,
            `${trackMeta.title}: ${level.title}`,
          )
          csvRequests.set(level.file, csvRequest)
        }
        return csvRequest.then((csv) => ({ level, csv }))
      }),
    )
    const parsedFiles = new Map<string, WordItem[]>()
    return csvFiles.flatMap(({ level, csv }) => {
      let words = parsedFiles.get(level.file)
      if (!words) {
        words = parseTrackCsv(csv, trackMeta.id)
        parsedFiles.set(level.file, words)
      }
      if (level.code === undefined) return words

      const levelWords = words.filter((word) => word.level === level.code)
      if (!levelWords.length) {
        throw new Error(
          `CSV "${level.file}" contains no entries for level "${level.code}"`,
        )
      }
      return levelWords
    })
  }

  if (!trackMeta.csvPath) {
    throw new Error(`Track "${trackMeta.title}" has no CSV file`)
  }
  return parseTrackCsv(await loadTrackCsv(trackMeta.csvPath, trackMeta.title), trackMeta.id)
}
