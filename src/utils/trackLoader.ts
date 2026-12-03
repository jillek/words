import type { TrackId, TrackLevel, TrackMeta, WordItem } from '../types/curriculum'

export const AVAILABLE_TRACKS: TrackMeta[] = [
  {
    id: 'amsterdamse-schoollijst',
    title: 'Amsterdamse Schoollijst',
    description: 'Everyday Dutch vocabulary for young learners.',
    language: 'nl-NL',
    category: 'toddler',
    csvPath: 'tracks/amsterdamse_schoollijst_starter.csv',
  },
  {
    id: 'hsk1',
    title: 'HSK 1',
    description: 'A beginner Mandarin vocabulary track.',
    language: 'zh-CN',
    category: 'adult',
    csvPath: 'tracks/hsk1_starter.csv',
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

function parseCsv(csv: string, trackId: TrackId): WordItem[] {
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
    translation: columnIndex(['translation', 'meaning']),
    audioFile: columnIndex(['audiofile', 'audio']),
    level: columnIndex(['level']),
  }

  const missingColumns = Object.entries(requiredColumns)
    .filter(([, index]) => index === -1)
    .map(([name]) => name)
  if (missingColumns.length) {
    throw new Error(`Track CSV is missing required columns: ${missingColumns.join(', ')}`)
  }

  const iconIndex = columnIndex(['icon'])
  const categoryIndex = columnIndex(['category'])
  const rows = lines.slice(1).map((line, index) => {
    const values = parseCsvLine(line, index + 2)
    const value = (column: number) => values[column] ?? ''
    const item: WordItem = {
      id: value(requiredColumns.id),
      word: value(requiredColumns.word),
      phonetic: value(requiredColumns.phonetic),
      translation: value(requiredColumns.translation),
      example: value(columnIndex(['example', 'examplesentence'])),
      audioFile: value(requiredColumns.audioFile),
      trackId,
      level: value(requiredColumns.level),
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
        words = parseCsv(csv, trackMeta.id)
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
  return parseCsv(await loadTrackCsv(trackMeta.csvPath, trackMeta.title), trackMeta.id)
}
