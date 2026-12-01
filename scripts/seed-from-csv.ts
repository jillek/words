import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import Papa from 'papaparse'

interface CsvRow {
  id: string
  word: string
  example: string
  category: string
  audio_file: string
  status: string
}

interface SeedRow {
  conceptId: string
  lexemeId: string
  audioId: string
  trackItemId: string
  conceptSlug: string
  word: string
  example: string | null
  category: string
  audioKey: string
  versionHash: string
  position: number
}

const MAX_PARAMETERS_PER_STATEMENT = 90
const TRACK_ID = 'track-gnb-mandarin'
const TRACK_SLUG = 'gnb-mandarin'
const REQUIRED_COLUMNS = [
  'id',
  'word',
  'example',
  'category',
  'audio_file',
  'status',
] as const

function sqlValue(value: string | number | null): string {
  if (value === null) return 'NULL'
  if (typeof value === 'number') return String(value)
  return `'${value.replaceAll("'", "''")}'`
}

function upsertStatements(
  table: string,
  columns: string[],
  rows: (string | number | null)[][],
  conflictColumn: string,
  updateColumns: string[],
): string[] {
  const rowsPerStatement = Math.floor(
    MAX_PARAMETERS_PER_STATEMENT / columns.length,
  )
  const statements: string[] = []

  for (let offset = 0; offset < rows.length; offset += rowsPerStatement) {
    const chunk = rows.slice(offset, offset + rowsPerStatement)
    const values = chunk
      .map((row) => `(${row.map(sqlValue).join(', ')})`)
      .join(',\n')
    const updates = updateColumns
      .map((column) => `${column} = excluded.${column}`)
      .join(', ')
    statements.push(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n${values}\n` +
        `ON CONFLICT (${conflictColumn}) DO UPDATE SET ${updates};`,
    )
  }
  return statements
}

async function loadRows(): Promise<SeedRow[]> {
  const csvPath = resolve('vocabulary.csv')
  const csv = (await readFile(csvPath, 'utf8')).replace(/^\uFEFF/, '')
  const parsed = Papa.parse<CsvRow>(csv, {
    header: true,
    skipEmptyLines: 'greedy',
  })

  if (parsed.errors.length > 0) {
    throw new Error(
      `Could not parse vocabulary.csv: ${parsed.errors
        .map((error) => error.message)
        .join('; ')}`,
    )
  }

  const fields = parsed.meta.fields ?? []
  const missingColumns = REQUIRED_COLUMNS.filter(
    (column) => !fields.includes(column),
  )
  if (missingColumns.length > 0) {
    throw new Error(
      `vocabulary.csv is missing columns: ${missingColumns.join(', ')}`,
    )
  }

  const seenIds = new Set<string>()
  return parsed.data.map((row, index) => {
    const id = row.id.trim()
    const word = row.word.trim()
    if (!id || !word) {
      throw new Error(`vocabulary.csv row ${index + 2} needs an id and word`)
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate vocabulary.csv id "${id}"`)
    }
    seenIds.add(id)

    const audioKey = row.audio_file.trim().replaceAll('\\', '/')
    const normalizedAudioKey = audioKey.replace(/^(?:\.\/)+/, '')
    const versionHash = createHash('sha256')
      .update(normalizedAudioKey || `missing-audio-${id}`)
      .digest('hex')

    return {
      conceptId: `concept-${id}`,
      lexemeId: `lexeme-${id}`,
      audioId: `audio-${id}`,
      trackItemId: `gnb-mandarin-${id}`,
      conceptSlug: `csv-${id}`,
      word,
      example: row.example.trim() || null,
      category: row.category.trim() || 'Uncategorized',
      audioKey: normalizedAudioKey,
      versionHash,
      position: index + 1,
    }
  })
}

function buildSql(rows: SeedRow[]): string {
  const statements = [
    ...upsertStatements(
      'concepts',
      ['id', 'slug', 'category'],
      rows.map(({ conceptId, conceptSlug, category }) => [
        conceptId,
        conceptSlug,
        category,
      ]),
      'slug',
      ['category'],
    ),
    ...upsertStatements(
      'lexemes',
      [
        'id',
        'concept_id',
        'lang_code',
        'script_text',
        'example_sentence',
      ],
      rows.map(({ lexemeId, conceptId, word, example }) => [
        lexemeId,
        conceptId,
        'zh-CN',
        word,
        example,
      ]),
      'id',
      ['concept_id', 'lang_code', 'script_text', 'example_sentence'],
    ),
    ...upsertStatements(
      'audio_assets',
      [
        'id',
        'lexeme_id',
        'clip_type',
        'r2_key',
        'version_hash',
        'tts_provider',
      ],
      rows
        .filter(({ audioKey }) => audioKey.length > 0)
        .map(({ audioId, lexemeId, audioKey, versionHash }) => [
          audioId,
          lexemeId,
          'combined',
          audioKey,
          versionHash,
          'legacy-csv',
        ]),
      'id',
      [
        'lexeme_id',
        'clip_type',
        'r2_key',
        'version_hash',
        'tts_provider',
      ],
    ),
    ...upsertStatements(
      'tracks',
      [
        'id',
        'slug',
        'title',
        'target_lang_code',
        'translation_lang_code',
        'audience',
        'is_free_tier',
      ],
      [[TRACK_ID, TRACK_SLUG, 'G&B Mandarin', 'zh-CN', 'en-US', 'adult', 1]],
      'slug',
      [
        'title',
        'target_lang_code',
        'translation_lang_code',
        'audience',
        'is_free_tier',
      ],
    ),
    ...upsertStatements(
      'track_items',
      ['id', 'track_id', 'concept_id', 'position'],
      rows.map(({ trackItemId, conceptId, position }) => [
        trackItemId,
        TRACK_ID,
        conceptId,
        position,
      ]),
      'id',
      ['track_id', 'concept_id', 'position'],
    ),
  ]
  return `${statements.join('\n\n')}\n`
}

async function main(): Promise<void> {
  if (!process.argv.includes('--local')) {
    throw new Error(
      'Refusing to seed a remote database. Run this script with --local.',
    )
  }

  const rows = await loadRows()
  if (rows.length === 0) {
    throw new Error('vocabulary.csv contains no data rows')
  }

  const sql = buildSql(rows)
  const tempDir = await mkdtemp(join(tmpdir(), 'mandarin-d1-seed-'))
  const sqlPath = join(tempDir, 'seed.sql')

  try {
    await writeFile(sqlPath, sql, 'utf8')
    const result = spawnSync(
      'wrangler',
      ['d1', 'execute', 'DB', '--local', '--file', sqlPath],
      { encoding: 'utf8' },
    )
    if (result.error) throw result.error
    if (result.status !== 0) {
      if (result.stdout) process.stdout.write(result.stdout)
      if (result.stderr) process.stderr.write(result.stderr)
      process.exitCode = result.status ?? 1
      return
    }
    console.log(`Seeded ${rows.length} concepts into the local D1 database.`)
  } finally {
    await rm(sqlPath, { force: true })
    await rmdir(tempDir)
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
