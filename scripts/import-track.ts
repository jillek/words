import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import Papa from 'papaparse'

const LANG_CODES = ['zh-CN', 'zh-HK', 'nl-NL', 'en-US'] as const
const AUDIENCES = ['adult', 'kids'] as const
const MAX_PARAMETERS_PER_STATEMENT = 90

type LangCode = (typeof LANG_CODES)[number]
type Audience = (typeof AUDIENCES)[number]

interface TrackMetadata {
  slug: string
  title: string
  targetLangCode: LangCode
  translationLangCode: LangCode
  audience: Audience
  isFreeTier: boolean
}

interface TrackItem {
  slug: string
  category: string
  scriptText: string
  romanization: string | null
  tonePattern: string | null
  exampleSentence: string | null
  exampleRomanization: string | null
  position: number
}

interface TrackImport {
  track: TrackMetadata
  items: TrackItem[]
}

type SqlValue = string | number | null | { expression: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sqlValue(value: SqlValue): string {
  if (typeof value === 'object' && value !== null) return value.expression
  if (value === null) return 'NULL'
  if (typeof value === 'number') return String(value)
  return `'${value.replaceAll("'", "''")}'`
}

function stableId(prefix: string, value: string): string {
  const hash = createHash('sha256').update(value).digest('hex').slice(0, 24)
  return `${prefix}-${hash}`
}

function readOption(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  if (index < 0) return undefined
  const value = args[index + 1]
  if (!value || value.startsWith('--')) {
    throw new Error(`Expected a value after ${name}`)
  }
  return value
}

function validateLangCode(value: unknown, field: string): LangCode {
  if (typeof value !== 'string' || !LANG_CODES.includes(value as LangCode)) {
    throw new Error(`${field} must be one of ${LANG_CODES.join(', ')}`)
  }
  return value as LangCode
}

function validateSlug(value: unknown, field: string): string {
  if (
    typeof value !== 'string' ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  ) {
    throw new Error(`${field} must be a lowercase hyphen-separated slug`)
  }
  return value
}

function optionalText(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') {
    throw new Error('Optional lexeme fields must be strings')
  }
  return value.trim() || null
}

function parseItem(value: unknown, index: number): TrackItem {
  if (!isRecord(value)) {
    throw new Error(`Item ${index + 1} must be an object`)
  }
  const slug = validateSlug(value.slug, `Item ${index + 1} slug`)
  const scriptText = value.scriptText ?? value.script_text
  if (typeof scriptText !== 'string' || !scriptText.trim()) {
    throw new Error(`Item "${slug}" must have scriptText`)
  }
  const category = value.category
  if (category !== undefined && typeof category !== 'string') {
    throw new Error(`Item "${slug}" category must be a string`)
  }
  const rawPosition = value.position
  const position =
    rawPosition === undefined ? index + 1 : Number(rawPosition)
  if (!Number.isSafeInteger(position) || position < 1) {
    throw new Error(`Item "${slug}" position must be a positive integer`)
  }

  return {
    slug,
    category:
      typeof category === 'string' && category.trim()
        ? category.trim()
        : 'Uncategorized',
    scriptText: scriptText.trim(),
    romanization: optionalText(value.romanization),
    tonePattern: optionalText(value.tonePattern ?? value.tone_pattern),
    exampleSentence: optionalText(
      value.exampleSentence ?? value.example_sentence,
    ),
    exampleRomanization: optionalText(
      value.exampleRomanization ?? value.example_romanization,
    ),
    position,
  }
}

function parseTrackMetadata(value: unknown): TrackMetadata {
  if (!isRecord(value)) throw new Error('track must be an object')
  const slug = validateSlug(value.slug, 'Track slug')
  if (typeof value.title !== 'string' || !value.title.trim()) {
    throw new Error(`Track "${slug}" must have a title`)
  }
  if (
    typeof value.audience !== 'string' ||
    !AUDIENCES.includes(value.audience as Audience)
  ) {
    throw new Error(`Track "${slug}" audience must be adult or kids`)
  }
  return {
    slug,
    title: value.title.trim(),
    targetLangCode: validateLangCode(
      value.targetLangCode ?? value.target_lang_code,
      'targetLangCode',
    ),
    translationLangCode: validateLangCode(
      value.translationLangCode ?? value.translation_lang_code ?? 'en-US',
      'translationLangCode',
    ),
    audience: value.audience as Audience,
    isFreeTier:
      value.isFreeTier === true ||
      value.is_free_tier === true ||
      value.isFreeTier === 1 ||
      value.is_free_tier === 1,
  }
}

function parseCsvItems(contents: string): TrackItem[] {
  const parsed = Papa.parse<Record<string, string>>(
    contents.replace(/^\uFEFF/, ''),
    {
      header: true,
      skipEmptyLines: 'greedy',
    },
  )
  if (parsed.errors.length) {
    throw new Error(
      `Could not parse CSV: ${parsed.errors
        .map((error) => error.message)
        .join('; ')}`,
    )
  }
  const fields = parsed.meta.fields ?? []
  if (!fields.includes('slug')) {
    throw new Error('CSV is missing required column "slug"')
  }
  if (!fields.includes('scriptText') && !fields.includes('script_text')) {
    throw new Error('CSV needs a "scriptText" or "script_text" column')
  }
  return parsed.data.map((row, index) => parseItem(row, index))
}

function csvTrackMetadata(args: string[]): TrackMetadata {
  const raw = {
    slug: readOption(args, '--slug'),
    title: readOption(args, '--title'),
    targetLangCode: readOption(args, '--target-lang'),
    translationLangCode: readOption(args, '--translation-lang') ?? 'en-US',
    audience: readOption(args, '--audience'),
    isFreeTier: args.includes('--free-tier'),
  }
  return parseTrackMetadata(raw)
}

function validateImport(data: TrackImport): TrackImport {
  if (data.items.length === 0) throw new Error('Import contains no items')
  const slugs = new Set<string>()
  const positions = new Set<number>()
  for (const item of data.items) {
    if (slugs.has(item.slug)) {
      throw new Error(`Duplicate concept slug "${item.slug}" in import`)
    }
    if (positions.has(item.position)) {
      throw new Error(`Duplicate track position ${item.position} in import`)
    }
    slugs.add(item.slug)
    positions.add(item.position)
  }
  return data
}

async function loadImport(args: string[]): Promise<TrackImport> {
  const file = readOption(args, '--file')
  if (!file) throw new Error('Provide an input file with --file')
  const contents = await readFile(resolve(file), 'utf8')
  if (file.toLowerCase().endsWith('.csv')) {
    return validateImport({
      track: csvTrackMetadata(args),
      items: parseCsvItems(contents),
    })
  }

  const parsed: unknown = JSON.parse(contents)
  if (!isRecord(parsed) || !Array.isArray(parsed.items)) {
    throw new Error('JSON input must contain a track object and an items array')
  }
  return validateImport({
    track: parseTrackMetadata(parsed.track),
    items: parsed.items.map(parseItem),
  })
}

function upsertValues(
  table: string,
  columns: string[],
  rows: SqlValue[][],
  conflictTarget: string,
  updateColumns: string[],
): string[] {
  const rowsPerStatement = Math.floor(
    MAX_PARAMETERS_PER_STATEMENT / columns.length,
  )
  const updates = updateColumns
    .map((column) => `${column} = excluded.${column}`)
    .join(', ')
  const statements: string[] = []
  for (let offset = 0; offset < rows.length; offset += rowsPerStatement) {
    const values = rows
      .slice(offset, offset + rowsPerStatement)
      .map((row) => `(${row.map(sqlValue).join(', ')})`)
      .join(',\n')
    statements.push(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n${values}\n` +
        `ON CONFLICT (${conflictTarget}) DO UPDATE SET ${updates};`,
    )
  }
  return statements
}

function buildSql({ track, items }: TrackImport): string {
  const trackId = stableId('track', track.slug)
  const conceptStatements = upsertValues(
    'concepts',
    ['id', 'slug', 'category'],
    items.map((item) => [
      stableId('concept', item.slug),
      item.slug,
      item.category,
    ]),
    'slug',
    ['category'],
  )

  const lexemeColumns = [
    'id',
    'concept_id',
    'lang_code',
    'script_text',
    'romanization',
    'tone_pattern',
    'example_sentence',
    'example_romanization',
  ]
  const lexemeRowsPerStatement = Math.floor(
    MAX_PARAMETERS_PER_STATEMENT / lexemeColumns.length,
  )
  const lexemeStatements: string[] = []
  for (
    let offset = 0;
    offset < items.length;
    offset += lexemeRowsPerStatement
  ) {
    const values = items
      .slice(offset, offset + lexemeRowsPerStatement)
      .map((item) => {
        const values = [
          stableId('lexeme', `${track.targetLangCode}:${item.slug}`),
          {
            expression: `(SELECT id FROM concepts WHERE slug = ${sqlValue(item.slug)})`,
          },
          track.targetLangCode,
          item.scriptText,
          item.romanization,
          item.tonePattern,
          item.exampleSentence,
          item.exampleRomanization,
        ]
        return `(${values.map(sqlValue).join(', ')})`
      })
      .join(',\n')
    lexemeStatements.push(
      `INSERT INTO lexemes (${lexemeColumns.join(', ')}) VALUES\n${values}\n` +
        `ON CONFLICT (id) DO UPDATE SET ` +
        `concept_id = excluded.concept_id, lang_code = excluded.lang_code, ` +
        `script_text = excluded.script_text, romanization = excluded.romanization, ` +
        `tone_pattern = excluded.tone_pattern, ` +
        `example_sentence = excluded.example_sentence, ` +
        `example_romanization = excluded.example_romanization;`,
    )
  }

  const trackStatements = upsertValues(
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
    [[
      trackId,
      track.slug,
      track.title,
      track.targetLangCode,
      track.translationLangCode,
      track.audience,
      track.isFreeTier ? 1 : 0,
    ]],
    'slug',
    [
      'title',
      'target_lang_code',
      'translation_lang_code',
      'audience',
      'is_free_tier',
    ],
  )
  const trackItemStatements = upsertValues(
    'track_items',
    ['id', 'track_id', 'concept_id', 'position'],
    items.map((item) => [
      stableId('track-item', `${track.slug}:${item.slug}`),
      trackId,
      {
        expression: `(SELECT id FROM concepts WHERE slug = ${sqlValue(item.slug)})`,
      },
      item.position,
    ]),
    'id',
    ['track_id', 'concept_id', 'position'],
  )

  return [
    ...conceptStatements,
    ...lexemeStatements,
    ...trackStatements,
    ...trackItemStatements,
  ].join('\n\n')
}

async function executeLocal(sql: string): Promise<void> {
  const tempDir = await mkdtemp(join(tmpdir(), 'mandarin-track-import-'))
  const sqlPath = join(tempDir, 'import.sql')
  try {
    await writeFile(sqlPath, `${sql}\n`, 'utf8')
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
    if (result.stdout) process.stdout.write(result.stdout)
    if (result.stderr) process.stderr.write(result.stderr)
    if (result.status !== 0) {
      throw new Error(`Local D1 import failed with exit code ${result.status}`)
    }
  } finally {
    await rm(sqlPath, { force: true })
    await rmdir(tempDir)
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  if (!dryRun && !args.includes('--local')) {
    throw new Error('Refusing to import remotely. Pass --local to continue.')
  }
  const data = await loadImport(args)
  const sql = buildSql(data)
  if (dryRun) {
    console.log(
      `Validated ${data.items.length} items for track "${data.track.slug}".`,
    )
    return
  }
  await executeLocal(sql)
  console.log(
    `Imported ${data.items.length} items into local track "${data.track.slug}".`,
  )
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
