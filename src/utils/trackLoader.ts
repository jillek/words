import type { TrackId, TrackMeta, WordItem } from '../types/curriculum'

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
    example: columnIndex(['example', 'examplesentence']),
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
  const rows = lines.slice(1).map((line, index) => {
    const values = parseCsvLine(line, index + 2)
    const value = (column: number) => values[column] ?? ''
    const item: WordItem = {
      id: value(requiredColumns.id),
      word: value(requiredColumns.word),
      phonetic: value(requiredColumns.phonetic),
      translation: value(requiredColumns.translation),
      example: value(requiredColumns.example),
      audioFile: value(requiredColumns.audioFile),
      trackId,
      level: value(requiredColumns.level),
      ...(iconIndex >= 0 && value(iconIndex) ? { icon: value(iconIndex) } : {}),
    }

    if (!item.id || !item.word || !item.audioFile || !item.level) {
      throw new Error(`Track CSV line ${index + 2} needs id, word, audioFile, and level values`)
    }
    return item
  })

  return rows
}

export async function loadTrackWords(trackMeta: TrackMeta): Promise<WordItem[]> {
  const baseUrl = import.meta.env.BASE_URL
  const csvPath = trackMeta.csvPath.replace(/^\/+/, '')
  const response = await fetch(`${baseUrl}${csvPath}`)

  if (!response.ok) {
    throw new Error(
      `Could not load "${trackMeta.title}" CSV (${response.status} ${response.statusText})`,
    )
  }

  return parseCsv(await response.text(), trackMeta.id)
}
