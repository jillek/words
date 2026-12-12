import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import worker, { type Env } from './worker'
import { ttsCacheKey } from './chatWorker'
import { pickVoice } from './lib/browserSpeech'

function createTestEnv() {
  const sqlite = new DatabaseSync(':memory:')
  for (const file of readdirSync('drizzle/migrations').filter((name) => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(`drizzle/migrations/${file}`, 'utf8'))
  }
  const prepare = (sql: string) => {
    let values: SQLInputValue[] = []
    const statement = {
      bind: (...params: SQLInputValue[]) => { values = params; return statement },
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: async () => {
        const result = sqlite.prepare(sql).run(...values)
        return { meta: { changes: Number(result.changes) } }
      },
    }
    return statement
  }
  const database = {
    prepare,
    batch: async (statements: { run: () => Promise<unknown> }[]) => {
      for (const statement of statements) await statement.run()
      return []
    },
  }
  const calls: { model: string; input: Record<string, unknown> }[] = []
  const env = {
    ASSETS: { fetch },
    AZURE_SPEECH_KEY: 'test-key',
    AZURE_SPEECH_REGION: 'test-region',
    DB: database,
    ASSESS_LIMITER: { limit: async () => ({ success: true }) },
    AI: {
      run: async (model: string, input: Record<string, unknown>) => {
        calls.push({ model, input })
        if (model.includes('whisper')) return { text: 'Hallo daar' }
        return { response: JSON.stringify({
          nativeSuggestion: 'Hallo daar', phonetic: 'hɑlo', translation: 'Hello',
          coachingTip: 'Nicely said.', teacherReply: 'Hoe gaat het?', teacherPhonetic: 'hu ɣat ət',
          teacherTranslation: 'How are you?',
        }) }
      },
    },
  } as unknown as Env
  return { env, sqlite, calls }
}

function chatRequest(path: string, method = 'GET', body?: FormData | string, token?: string) {
  const headers = new Headers({ Origin: 'https://localhost', 'CF-Connecting-IP': '192.0.2.1' })
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (typeof body === 'string') headers.set('Content-Type', 'application/json')
  return new Request(`https://littlebylittle.jillekuipers.com/api/chat/${path}`, {
    method, headers, ...(body ? { body } : {}),
  })
}

function form(message: string, conversationId?: string): FormData {
  const data = new FormData()
  data.set('locale', 'nl-NL')
  data.set('scenarioId', 'bakery')
  data.set('text', message)
  if (conversationId) data.set('conversationId', conversationId)
  return data
}

function audioForm(): FormData {
  const buffer = new ArrayBuffer(32_044)
  const view = new DataView(buffer)
  for (const [offset, label] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']] as const) {
    for (let i = 0; i < label.length; i++) view.setUint8(offset + i, label.charCodeAt(i))
  }
  view.setUint32(4, buffer.byteLength - 8, true)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16_000, true)
  view.setUint32(28, 32_000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  view.setUint32(40, buffer.byteLength - 44, true)
  const data = new FormData()
  data.set('locale', 'nl-NL')
  data.set('scenarioId', 'bakery')
  data.set('audio', new Blob([buffer], { type: 'audio/wav' }), 'voice.wav')
  return data
}

async function addUser(sqlite: DatabaseSync, id: string, token: string, plan: 'free' | 'pro' = 'free') {
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
    (byte) => byte.toString(16).padStart(2, '0')).join('')
  sqlite.prepare("INSERT INTO users (id, provider, provider_sub, plan) VALUES (?, 'google', ?, ?)").run(id, id, plan)
  sqlite.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, '2099-01-01T00:00:00.000Z')").run(hash, id)
}

test('guest preview keeps messages out of D1 and enforces the three-turn quota', async () => {
  const { env, sqlite, calls } = createTestEnv()
  try {
    for (let i = 0; i < 3; i++) {
      const response = await worker.fetch(chatRequest('turn', 'POST', form('Hallo')), env)
      assert.equal(response.status, 200)
      const data = await response.json() as { conversation: unknown; turns: unknown[] }
      assert.equal(data.conversation, null)
      assert.equal(data.turns.length, 2)
    }
    const limited = await worker.fetch(chatRequest('turn', 'POST', form('Hallo')), env)
    assert.equal(limited.status, 429)
    assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM conversations').get() as { n: number }).n, 0)
    assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM conversation_turns').get() as { n: number }).n, 0)
    assert.equal(calls.length, 3)
    assert.equal(calls[0]?.input.max_tokens, 600)
  } finally { sqlite.close() }
})

test('a guest preview can be saved only after sign-in', async () => {
  const { env, sqlite } = createTestEnv()
  const token = 'E'.repeat(43)
  try {
    const response = await worker.fetch(chatRequest('turn', 'POST', form('Hallo')), env)
    const data = await response.json() as { turns: unknown[] }
    const body = JSON.stringify({ previewId: 'preview-1', scenarioId: 'bakery', locale: 'nl-NL', turns: data.turns })
    assert.equal((await worker.fetch(chatRequest('import', 'POST', body), env)).status, 401)
    await addUser(sqlite, 'new-user', token)
    const saved = await worker.fetch(chatRequest('import', 'POST', body, token), env)
    assert.equal(saved.status, 200)
    const savedData = await saved.json() as { conversation: { id: string }; turns: unknown[] }
    assert.equal(savedData.turns.length, 2)
    assert.equal((await worker.fetch(chatRequest(`threads/${savedData.conversation.id}`, 'GET', undefined, token), env)).status, 200)
    const retried = await worker.fetch(chatRequest('import', 'POST', body, token), env)
    assert.equal((await retried.json() as { conversation: { id: string } }).conversation.id, savedData.conversation.id)
  } finally { sqlite.close() }
})

test('signed-in conversations persist, resume, save phrases and reject other users', async () => {
  const { env, sqlite, calls } = createTestEnv()
  const token = 'A'.repeat(43)
  const otherToken = 'B'.repeat(43)
  try {
    await addUser(sqlite, 'user-1', token)
    await addUser(sqlite, 'user-2', otherToken)
    const response = await worker.fetch(chatRequest('turn', 'POST', form('Hallo'), token), env)
    assert.equal(response.status, 200)
    const data = await response.json() as { conversation: { id: string }; turns: { id: number; role: string }[] }
    assert.equal(data.turns.length, 2)
    assert.equal(data.turns[1]?.role, 'teacher')
    const saved = await worker.fetch(chatRequest('phrases', 'POST', JSON.stringify({ turnId: data.turns[1]?.id }), token), env)
    assert.equal(saved.status, 200)
    const resumed = await worker.fetch(chatRequest(`threads/${data.conversation.id}`, 'GET', undefined, token), env)
    const resumedData = await resumed.json() as { turns: { saved: number }[] }
    assert.equal(resumedData.turns[1]?.saved, 1)
    const denied = await worker.fetch(chatRequest(`threads/${data.conversation.id}`, 'GET', undefined, otherToken), env)
    assert.equal(denied.status, 404)
    for (let i = 0; i < 4; i++) {
      assert.equal((await worker.fetch(chatRequest('turn', 'POST', form(`Turn ${i}`, data.conversation.id), token), env)).status, 200)
    }
    assert.equal((await worker.fetch(chatRequest('turn', 'POST', form('Sixth', data.conversation.id), token), env)).status, 429)
    const messages = calls[4]?.input.messages as { role: string; content: string }[]
    assert.equal(messages.length, 8)
  } finally { sqlite.close() }
})

test('global estimated budget rejects further turns before invoking AI', async () => {
  const { env, sqlite, calls } = createTestEnv()
  try {
    sqlite.prepare("INSERT INTO ai_teacher_usage (day_key, client_key, kind, neuron_units) VALUES (?, 'other', 'turn', 8490)")
      .run(new Date().toISOString().slice(0, 10))
    const response = await worker.fetch(chatRequest('turn', 'POST', form('Hallo')), env)
    assert.equal(response.status, 429)
    assert.equal(calls.length, 0)
  } finally { sqlite.close() }
})

test('free audio uses Whisper on every turn but reserves Azure only for the first assessment', async () => {
  const { env, sqlite, calls } = createTestEnv()
  const token = 'C'.repeat(43)
  const originalFetch = globalThis.fetch
  let azureCalls = 0
  globalThis.fetch = async () => {
    azureCalls++
    return Response.json({
      RecognitionStatus: 'Success',
      NBest: [{
        Display: 'Hallo daar',
        PronunciationAssessment: { AccuracyScore: 82 },
        Words: [{ Syllables: [{ Syllable: 'hal', PronunciationAssessment: { AccuracyScore: 77 } }] }],
      }],
    })
  }
  try {
    await addUser(sqlite, 'free-audio', token)
    const first = await worker.fetch(chatRequest('turn', 'POST', audioForm(), token), env)
    assert.equal(first.status, 200)
    const data = await first.json() as { turns: { pronunciationScore: number | null; pronunciationDetails: string | null }[] }
    assert.equal(data.turns[0]?.pronunciationScore, 82)
    assert.match(data.turns[0]?.pronunciationDetails ?? '', /hal/u)
    assert.equal((await worker.fetch(chatRequest('turn', 'POST', audioForm(), token), env)).status, 200)
    assert.equal(azureCalls, 1)
    assert.equal(calls.filter((call) => call.model.includes('whisper')).length, 2)
    const usage = sqlite.prepare('SELECT COUNT(*) AS n, SUM(seconds_used) AS seconds FROM speech_usage').get() as { n: number; seconds: number }
    assert.equal(usage.n, 1)
    assert.equal(usage.seconds, 1)
  } finally {
    globalThis.fetch = originalFetch
    sqlite.close()
  }
})

test('pro audio is assessed and transcribed by Azure, not Whisper', async () => {
  const { env, sqlite, calls } = createTestEnv()
  const token = 'D'.repeat(43)
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => Response.json({
    RecognitionStatus: 'Success',
    NBest: [{ Display: 'Hallo daar', PronunciationAssessment: { AccuracyScore: 88 }, Words: [] }],
  })
  try {
    await addUser(sqlite, 'pro-audio', token, 'pro')
    const response = await worker.fetch(chatRequest('turn', 'POST', audioForm(), token), env)
    assert.equal(response.status, 200)
    const data = await response.json() as { turns: { pronunciationScore: number | null }[] }
    assert.equal(data.turns[0]?.pronunciationScore, 88)
    assert.equal(calls.some((call) => call.model.includes('whisper')), false)
    assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM speech_usage').get() as { n: number }).n, 1)
  } finally {
    globalThis.fetch = originalFetch
    sqlite.close()
  }
})

test('pro users are limited to 60 turns per day', async () => {
  const { env, sqlite } = createTestEnv()
  const token = 'F'.repeat(43)
  try {
    await addUser(sqlite, 'pro-limit', token, 'pro')
    const insert = sqlite.prepare("INSERT INTO ai_teacher_usage (day_key, client_key, kind, neuron_units) VALUES (?, 'user:pro-limit', 'turn', 40)")
    for (let i = 0; i < 59; i++) insert.run(new Date().toISOString().slice(0, 10))
    assert.equal((await worker.fetch(chatRequest('turn', 'POST', form('Hallo'), token), env)).status, 200)
    assert.equal((await worker.fetch(chatRequest('turn', 'POST', form('Hallo'), token), env)).status, 429)
  } finally { sqlite.close() }
})

test('rejects audio over 15 seconds and returns a friendly AI quota error', async () => {
  const { env, sqlite, calls } = createTestEnv()
  try {
    const data = audioForm()
    data.set('audio', new Blob([new Uint8Array(480_046)]), 'too-long.wav')
    assert.equal((await worker.fetch(chatRequest('turn', 'POST', data), env)).status, 400)
    assert.equal(calls.length, 0)
    env.AI = { run: async () => { throw Object.assign(new Error('quota'), { status: 429 }) } } as unknown as Env['AI']
    const response = await worker.fetch(chatRequest('turn', 'POST', form('Hallo')), env)
    assert.equal(response.status, 429)
    assert.match((await response.json() as { error: string }).error, /quota/u)
  } finally { sqlite.close() }
})

const fullReply = {
  nativeSuggestion: 'Hallo daar', phonetic: 'hɑlo', translation: 'Hello', coachingTip: 'Nicely said.',
  teacherReply: 'Hoe gaat het?', teacherPhonetic: 'hu ɣat ət', teacherTranslation: 'How are you?',
}

async function turnWithAi(responses: unknown[]) {
  const { env, sqlite } = createTestEnv()
  let count = 0
  env.AI = { run: async () => ({ response: responses[Math.min(count++, responses.length - 1)] }) } as unknown as Env['AI']
  try {
    const response = await worker.fetch(chatRequest('turn', 'POST', form('Hallo')), env)
    return { response, body: await response.json() as { turns?: { spokenText: string; translation: string | null; coachingTip: string | null }[]; code?: string; error?: string }, count }
  } finally { sqlite.close() }
}

test('accepts an already-parsed object response', async () => {
  const { response, body } = await turnWithAi([fullReply])
  assert.equal(response.status, 200)
  assert.equal(body.turns?.[1]?.spokenText, 'Hoe gaat het?')
})

test('accepts a string response', async () => {
  const { response, body } = await turnWithAi([JSON.stringify(fullReply)])
  assert.equal(response.status, 200)
  assert.equal(body.turns?.[1]?.spokenText, 'Hoe gaat het?')
})

test('accepts a string wrapped in json fences', async () => {
  const { response, body } = await turnWithAi(['```json\n' + JSON.stringify(fullReply) + '\n```'])
  assert.equal(response.status, 200)
  assert.equal(body.turns?.[1]?.spokenText, 'Hoe gaat het?')
})

test('retries once on truncated JSON then succeeds', async () => {
  const { response, body, count } = await turnWithAi(['{"teacherReply": "Hoe ga', JSON.stringify(fullReply)])
  assert.equal(response.status, 200)
  assert.equal(body.turns?.[1]?.spokenText, 'Hoe gaat het?')
  assert.ok(count >= 2)
})

test('returns a clean coded 503 when JSON stays invalid', async () => {
  const originalError = console.error
  console.error = () => {}
  try {
    const { response, body } = await turnWithAi(['{"teacherReply": "Hoe ga'])
    assert.equal(response.status, 503)
    assert.equal(body.code, 'ai_invalid_response')
    assert.doesNotMatch(JSON.stringify(body), /Hoe ga/u)
  } finally { console.error = originalError }
})

test('fills missing optional fields with empty strings', async () => {
  const { response, body } = await turnWithAi([{ teacherReply: 'Hoe gaat het?' }])
  assert.equal(response.status, 200)
  assert.equal(body.turns?.[0]?.translation, '')
  assert.equal(body.turns?.[1]?.spokenText, 'Hoe gaat het?')
})

test('tts cache key ignores whitespace differences and depends on the voice', async () => {
  const a = await ttsCacheKey('nl-NL', 'nl-NL-ColetteNeural', '  Hoe  gaat\n het? ')
  assert.equal(a, await ttsCacheKey('nl-NL', 'nl-NL-ColetteNeural', 'Hoe gaat het?'))
  assert.match(a, /^tts\/v1\/nl-NL\/nl-NL-ColetteNeural\/[0-9a-f]{64}\.mp3$/u)
  assert.notEqual(a, await ttsCacheKey('nl-NL', 'nl-NL-FennaNeural', 'Hoe gaat het?'))
})

test('pickVoice prefers exact, then prefix, with zh-HK preferring HK/TW', () => {
  const v = (lang: string, name = lang, localService = true) => ({ lang, name, localService }) as SpeechSynthesisVoice
  assert.equal(pickVoice([v('nl_BE'), v('nl_NL'), v('en-US')], 'nl-NL')?.lang, 'nl_NL')
  assert.equal(pickVoice([v('en-US'), v('nl-BE')], 'nl-NL')?.lang, 'nl-BE')
  assert.equal(pickVoice([v('zh-CN'), v('zh-TW')], 'zh-HK')?.lang, 'zh-TW')
  assert.equal(pickVoice([v('zh-CN'), v('zh-TW'), v('zh-HK')], 'zh-HK')?.lang, 'zh-HK')
  assert.equal(pickVoice([v('nl-NL', 'Plain'), v('nl-NL', 'Ellen (Premium)')], 'nl-NL')?.name, 'Ellen (Premium)')
  assert.equal(pickVoice([v('en-US')], 'nl-NL'), null)
  assert.equal(pickVoice([v('en-US')], 'zh-CN'), null)
  assert.equal(pickVoice([v('zh-CN')], 'zh-HK'), null)
  assert.equal(pickVoice([v('zh-TW')], 'zh-CN'), null)
})

test('free tts: miss calls Azure once and stores, even at the limit the second request is a free cache hit', async () => {
  const { env, sqlite } = createTestEnv()
  const token = 'G'.repeat(43)
  const store = new Map<string, { body: ArrayBuffer; options: unknown }>()
  env.TTS_CACHE = {
    get: async (key: string) => store.has(key) ? { body: store.get(key)!.body } : null,
    put: async (key: string, body: ArrayBuffer, options: unknown) => { store.set(key, { body, options }) },
  } as unknown as Env['TTS_CACHE']
  const originalFetch = globalThis.fetch
  let azureCalls = 0
  let ssml = ''
  globalThis.fetch = (async (_input, init) => { azureCalls++; ssml = String(init?.body); return new Response(new Uint8Array([1, 2, 3])) }) as typeof fetch
  try {
    await addUser(sqlite, 'free-tts', token)
    const otherToken = 'H'.repeat(43)
    await addUser(sqlite, 'other-tts', otherToken)
    const turn = await worker.fetch(chatRequest('turn', 'POST', form('Hallo'), token), env)
    const data = await turn.json() as { turns: { id: number }[] }
    const request = () => chatRequest('tts', 'POST', JSON.stringify({ turnId: data.turns[1]!.id }), token)
    const denied = await worker.fetch(chatRequest('tts', 'POST', JSON.stringify({ turnId: data.turns[1]!.id }), otherToken), env)
    assert.equal(denied.status, 404)
    const miss = await worker.fetch(request(), env)
    assert.equal(miss.status, 200)
    assert.equal(miss.headers.get('X-TTS-Cache'), 'MISS')
    assert.deepEqual([...new Uint8Array(await miss.arrayBuffer())], [1, 2, 3])
    assert.equal(azureCalls, 1)
    assert.equal(store.size, 1)
    assert.match([...store.keys()][0]!, /\/nl-NL\/nl-NL-ColetteNeural\//u)
    assert.match(ssml, /<voice name="nl-NL-ColetteNeural">/u)
    const usage = () => (sqlite.prepare("SELECT COUNT(*) AS n FROM ai_teacher_usage WHERE kind = 'tts'").get() as { n: number }).n
    assert.equal(usage(), 1)
    const insert = sqlite.prepare("INSERT INTO ai_teacher_usage (day_key, client_key, kind) VALUES (?, 'user:free-tts', 'tts')")
    for (let i = 0; i < 14; i++) insert.run(new Date().toISOString().slice(0, 10))
    const hit = await worker.fetch(request(), env)
    assert.equal(hit.headers.get('X-TTS-Cache'), 'HIT')
    assert.match(hit.headers.get('Cache-Control') ?? '', /immutable/u)
    assert.equal(azureCalls, 1)
    assert.equal(usage(), 15)
  } finally {
    globalThis.fetch = originalFetch
    sqlite.close()
  }
})

test('guests must sign in for teacher speech', async () => {
  const { env, sqlite } = createTestEnv()
  try {
    const response = await worker.fetch(chatRequest('tts', 'POST', JSON.stringify({ turnId: 1 })), env)
    assert.equal(response.status, 401)
    assert.deepEqual(await response.json(), { error: "Sign in to hear the teacher's voice.", code: 'tts_sign_in' })
  } finally { sqlite.close() }
})

for (const [plan, limit] of [['free', 15], ['pro', 60]] as const) {
  test(`${plan} teacher voice allows ${limit} cache misses per day`, async () => {
    const { env, sqlite } = createTestEnv()
    const token = (plan === 'free' ? 'I' : 'J').repeat(43)
    let azureCalls = 0
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => { azureCalls++; return new Response(new Uint8Array([1])) }
    env.TTS_CACHE = { get: async () => null, put: async () => {} } as unknown as Env['TTS_CACHE']
    try {
      await addUser(sqlite, 'limit-user', token, plan)
      const turn = await worker.fetch(chatRequest('turn', 'POST', form('Hallo'), token), env)
      const data = await turn.json() as { turns: { id: number }[] }
      const request = () => chatRequest('tts', 'POST', JSON.stringify({ turnId: data.turns[1]!.id }), token)
      const insert = sqlite.prepare("INSERT INTO ai_teacher_usage (day_key, client_key, kind) VALUES (?, 'user:limit-user', 'tts')")
      for (let i = 0; i < limit - 1; i++) insert.run(new Date().toISOString().slice(0, 10))
      assert.equal((await worker.fetch(request(), env)).status, 200)
      const response = await worker.fetch(request(), env)
      assert.equal(response.status, 429)
      assert.deepEqual(await response.json(), {
        error: "You've used today's teacher voice plays. Upgrade to Pro for more, or come back tomorrow.",
        code: 'tts_daily_limit',
      })
      assert.equal(azureCalls, 1)
      assert.equal((sqlite.prepare("SELECT COUNT(*) AS n FROM ai_teacher_usage WHERE kind = 'tts'").get() as { n: number }).n, limit)
    } finally {
      globalThis.fetch = originalFetch
      sqlite.close()
    }
  })
}

test('Chinese Azure voices match the voice in the cache key', async () => {
  const { env, sqlite } = createTestEnv()
  const token = 'K'.repeat(43)
  const keys: string[] = []
  const ssml: string[] = []
  const originalFetch = globalThis.fetch
  env.TTS_CACHE = {
    get: async (key: string) => { keys.push(key); return null },
    put: async () => {},
  } as unknown as Env['TTS_CACHE']
  globalThis.fetch = async (_input, init) => { ssml.push(String(init?.body)); return new Response(new Uint8Array([1])) }
  try {
    await addUser(sqlite, 'chinese-tts', token)
    const turn = await worker.fetch(chatRequest('turn', 'POST', form('Hallo'), token), env)
    const data = await turn.json() as { conversation: { id: string }; turns: { id: number }[] }
    for (const [locale, voice] of [['zh-CN', 'zh-CN-XiaoxiaoNeural'], ['zh-HK', 'zh-HK-HiuMaanNeural']] as const) {
      sqlite.prepare('UPDATE conversations SET locale = ? WHERE id = ?').run(locale, data.conversation.id)
      const response = await worker.fetch(chatRequest('tts', 'POST', JSON.stringify({ turnId: data.turns[1]!.id }), token), env)
      assert.equal(response.status, 200)
      assert.ok(keys.at(-1)?.includes(`/${locale}/${voice}/`))
      assert.ok(ssml.at(-1)?.includes(`<voice name="${voice}">`))
    }
  } finally {
    globalThis.fetch = originalFetch
    sqlite.close()
  }
})
