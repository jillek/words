import { createHash } from 'node:crypto'
import {
  access,
  mkdtemp,
  readFile,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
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
  id: string
  conceptId: string
  lexemeId: string
  trackItemId: string
  conceptSlug: string
  word: string
  example: string | null
  category: string
  audioFile: string
  position: number
}

interface AudioAssetSeed {
  id: string
  lexemeId: string
  clipType: 'word' | 'sentence' | 'combined'
  r2Key: string
  versionHash: string
  pitchContourJson: string | null
}

type PitchContours = Record<string, number[] | null>

const MAX_PARAMETERS_PER_STATEMENT = 90
const TRACK_ID = 'track-gnb-mandarin'
const TRACK_SLUG = 'gnb-mandarin'
const AUDIO_DIR = resolve('audio')
const REQUIRED_COLUMNS = [
  'id',
  'word',
  'example',
  'category',
  'audio_file',
  'status',
] as const

function readOption(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  if (index < 0) return undefined
  const value = args[index + 1]
  if (!value || value.startsWith('--')) {
    throw new Error(`Expected a value after ${name}`)
  }
  return value
}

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
  updateExpressions: Record<string, string> = {},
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
      .map(
        (column) =>
          `${column} = ${updateExpressions[column] ?? `excluded.${column}`}`,
      )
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

    const audioFile = row.audio_file.trim().replaceAll('\\', '/')

    return {
      id,
      conceptId: `concept-${id}`,
      lexemeId: `lexeme-${id}`,
      trackItemId: `gnb-mandarin-${id}`,
      conceptSlug: `csv-${id}`,
      word,
      example: row.example.trim() || null,
      category: row.category.trim() || 'Uncategorized',
      audioFile,
      position: index + 1,
    }
  })
}

async function loadPitchContours(path: string): Promise<PitchContours> {
  let contents: string
  try {
    contents = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }

  const parsed: unknown = JSON.parse(contents)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Pitch contour file must contain a JSON object')
  }

  const contours: PitchContours = {}
  for (const [r2Key, value] of Object.entries(parsed)) {
    if (
      value !== null &&
      (!Array.isArray(value) ||
        !value.every(
          (point) => typeof point === 'number' && Number.isFinite(point),
        ))
    ) {
      throw new Error(`Invalid pitch contour for "${r2Key}"`)
    }
    contours[r2Key] = value as number[] | null
  }
  return contours
}

async function getAudioAssets(
  rows: SeedRow[],
  pitchContoursPath: string,
): Promise<AudioAssetSeed[]> {
  const pitchContours = await loadPitchContours(pitchContoursPath)
  const assets: AudioAssetSeed[] = []

  for (const row of rows) {
    if (!row.audioFile) continue
    const basePath = resolve(row.audioFile)
    const audioRelativePath = relative(AUDIO_DIR, basePath)
    if (
      audioRelativePath.startsWith('..') ||
      audioRelativePath === '' ||
      !basePath.toLowerCase().endsWith('.mp3')
    ) {
      throw new Error(
        `CSV audio_file must point to an MP3 inside audio/: "${row.audioFile}"`,
      )
    }

    const candidates: {
      path: string
      clipType: AudioAssetSeed['clipType']
    }[] = row.example
      ? [
          { path: basePath, clipType: 'combined' },
          {
            path: basePath.replace(/\.mp3$/i, '_word.mp3'),
            clipType: 'word',
          },
          {
            path: basePath.replace(/\.mp3$/i, '_sentence.mp3'),
            clipType: 'sentence',
          },
        ]
      : [{ path: basePath, clipType: 'sentence' }]

    for (const candidate of candidates) {
      try {
        await access(candidate.path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw error
      }

      const r2Key = relative(resolve(), candidate.path).split('\\').join('/')
      assets.push({
        id:
          candidate.clipType === 'combined'
            ? `audio-${row.id}`
            : `audio-${row.id}-${candidate.clipType}`,
        lexemeId: row.lexemeId,
        clipType: candidate.clipType,
        r2Key,
        versionHash: createHash('sha256')
          .update(await readFile(candidate.path))
          .digest('hex'),
        pitchContourJson:
          pitchContours[r2Key] == null
            ? null
            : JSON.stringify(pitchContours[r2Key]),
      })
    }
  }
  return assets
}

function buildSql(rows: SeedRow[], audioAssets: AudioAssetSeed[]): string {
  const staleStandaloneAudioIds = rows
    .filter((row) => !row.example)
    .map((row) => `audio-${row.id}`)
  const cleanupStatements: string[] = []
  for (
    let offset = 0;
    offset < staleStandaloneAudioIds.length;
    offset += MAX_PARAMETERS_PER_STATEMENT
  ) {
    const ids = staleStandaloneAudioIds
      .slice(offset, offset + MAX_PARAMETERS_PER_STATEMENT)
      .map(sqlValue)
      .join(', ')
    cleanupStatements.push(
      `DELETE FROM audio_assets WHERE clip_type = 'combined' AND id IN (${ids});`,
    )
  }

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
    ...cleanupStatements,
    ...upsertStatements(
      'audio_assets',
      [
        'id',
        'lexeme_id',
        'clip_type',
        'r2_key',
        'version_hash',
        'tts_provider',
        'pitch_contour_json',
      ],
      audioAssets.map(
        ({
          id,
          lexemeId,
          clipType,
          versionHash,
          pitchContourJson,
          r2Key,
        }) => [
          id,
          lexemeId,
          clipType,
          r2Key,
          versionHash,
          'legacy-csv',
          pitchContourJson,
        ],
      ),
      'id',
      [
        'lexeme_id',
        'clip_type',
        'r2_key',
        'version_hash',
        'tts_provider',
        'pitch_contour_json',
      ],
      {
        pitch_contour_json:
          'COALESCE(excluded.pitch_contour_json, audio_assets.pitch_contour_json)',
      },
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

  const pitchContoursPath = resolve(
    readOption(process.argv.slice(2), '--pitch-contours') ??
      'audio/pitch_contours.json',
  )
  const audioAssets = await getAudioAssets(rows, pitchContoursPath)
  const sql = buildSql(rows, audioAssets)
  const tempDir = await mkdtemp(join(tmpdir(), 'mandarin-d1-seed-'))
  const sqlPath = join(tempDir, 'seed.sql')

  try {
    await writeFile(sqlPath, sql, 'utf8')
    const result = spawnSync(
      'npm',
      [
        'exec',
        '--',
        'wrangler',
        'd1',
        'execute',
        'DB',
        '--local',
        '--file',
        sqlPath,
      ],
      { encoding: 'utf8' },
    )
    if (result.error) throw result.error
    if (result.status !== 0) {
      if (result.stdout) process.stdout.write(result.stdout)
      if (result.stderr) process.stderr.write(result.stderr)
      process.exitCode = result.status ?? 1
      return
    }
    console.log(
      `Seeded ${rows.length} concepts and ${audioAssets.length} audio assets into the local D1 database.`,
    )
  } finally {
    await rm(sqlPath, { force: true })
    await rmdir(tempDir)
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
