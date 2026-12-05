import assert from "node:assert/strict"
import test from "node:test"
import worker, { type Env } from "./worker"

function makeWav(size: number): Blob {
  const buffer = new ArrayBuffer(size)
  const view = new DataView(buffer)
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  text(0, "RIFF")
  view.setUint32(4, size - 8, true)
  text(8, "WAVE")
  text(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16_000, true)
  view.setUint32(28, 32_000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, "data")
  view.setUint32(40, size - 44, true)
  return new Blob([buffer], { type: "audio/wav" })
}

function makeRequest(audio = makeWav(4_000), origin = "https://littlebylittle.jillekuipers.com"): Request {
  const form = new FormData()
  form.append("audio", audio, "recording.wav")
  form.append("referenceText", "你好")
  form.append("locale", "zh-CN")
  return new Request("https://littlebylittle.jillekuipers.com/api/assess", {
    method: "POST",
    headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.1" },
    body: form,
  })
}

function makeEnv(options: {
  rateLimited?: boolean
  insertChanges?: number
  monthTotal?: number
  onBatch?: () => void
  authenticatedUser?: boolean
} = {}): Env {
  const database = {
    batch: async () => {
      options.onBatch?.()
      return []
    },
    prepare: (query: string) => ({
      bind: (..._values: unknown[]) => ({
        run: async () => ({ meta: { changes: options.insertChanges ?? 1 } }),
        first: async () => query.includes("INSERT INTO users")
          ? {
            id: "user-1",
            email: "learner@example.com",
            displayName: "Learner",
            plan: "free",
          }
          : query.includes("FROM sessions JOIN users") && options.authenticatedUser
            ? {
                id: "user-1",
                email: "learner@example.com",
                displayName: "Learner",
                plan: "free",
              }
            : { total: options.monthTotal ?? 0 },
      }),
    }),
  }
  return {
    ASSETS: { fetch },
    AZURE_SPEECH_KEY: "test-key",
    AZURE_SPEECH_REGION: "westeurope",
    DB: database as unknown as Env["DB"],
    ASSESS_LIMITER: {
      limit: async () => ({ success: !options.rateLimited }),
    } as Env["ASSESS_LIMITER"],
  } as Env
}

test("rejects untrusted origins before rate limiting or Azure", async () => {
  const response = await worker.fetch(makeRequest(undefined, "https://evil.example"), makeEnv())
  assert.equal(response.status, 403)
})

test("serves the Apple association file as JSON without redirects", async () => {
  const env = makeEnv()
  let assetRequest: Request | undefined
  env.ASSETS = {
    fetch: async (request) => {
      assetRequest = request as Request
      return new Response('{"applinks":{}}', { headers: { "Content-Type": "text/plain" } })
    },
  }
  const response = await worker.fetch(
    new Request("https://littlebylittle.jillekuipers.com/.well-known/apple-app-site-association"),
    env,
  )
  assert.equal(assetRequest?.url, "https://littlebylittle.jillekuipers.com/.well-known/apple-app-site-association")
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("Content-Type"), "application/json")
  assert.equal(response.headers.get("Location"), null)
  assert.deepEqual(await response.json(), { applinks: {} })
})

test("allows HTTPS localhost as the Capacitor app origin", async () => {
  const response = await worker.fetch(new Request("https://littlebylittle.jillekuipers.com/api/assess", {
    method: "OPTIONS",
    headers: {
      Origin: "https://localhost",
      "Access-Control-Request-Method": "POST",
    },
  }), makeEnv())
  assert.equal(response.status, 204)
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://localhost")
  assert.match(response.headers.get("Access-Control-Allow-Methods") ?? "", /POST/u)
})

test("allows authenticated GET requests in CORS preflight", async () => {
  const response = await worker.fetch(new Request("https://littlebylittle.jillekuipers.com/api/me", {
    method: "OPTIONS",
    headers: {
      Origin: "https://littlebylittle.jillekuipers.com",
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "authorization",
    },
  }), makeEnv())
  assert.equal(response.status, 204)
  assert.match(response.headers.get("Access-Control-Allow-Methods") ?? "", /GET/u)
  assert.match(response.headers.get("Access-Control-Allow-Headers") ?? "", /Authorization/u)
})

test("returns public provider client IDs and allows Capacitor origin", async () => {
  const env = makeEnv()
  env.GOOGLE_CLIENT_ID = "  web-client-id  , other-client-id"
  env.APPLE_WEB_CLIENT_ID = "apple-service-id"
  const response = await worker.fetch(new Request("https://littlebylittle.jillekuipers.com/api/auth/config", {
    headers: { Origin: "https://localhost" },
  }), env)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://localhost")
  assert.deepEqual(await response.json(), {
    googleClientId: "web-client-id",
    appleClientId: "apple-service-id",
  })
})

test("returns default client configuration when provider IDs are missing", async () => {
  const response = await worker.fetch(
    new Request("https://littlebylittle.jillekuipers.com/api/auth/config"),
    makeEnv(),
  )
  assert.deepEqual(await response.json(), {
    googleClientId: null,
    appleClientId: "com.jillekuipers.littlebylittle",
  })
})

test("ensures speech usage exists before returning an authenticated account", async () => {
  let batchCalled = false
  const env = makeEnv({
    authenticatedUser: true,
    onBatch: () => { batchCalled = true },
  })
  const response = await worker.fetch(new Request("https://littlebylittle.jillekuipers.com/api/me", {
    headers: {
      Origin: "https://littlebylittle.jillekuipers.com",
      Authorization: `Bearer ${"A".repeat(43)}`,
    },
  }), env)
  assert.equal(response.status, 200)
  assert.equal(batchCalled, true)
  const body = await response.json() as { user: { id: string }; dailySpeechLimitSeconds: number }
  assert.equal(body.user.id, "user-1")
  assert.equal(body.dailySpeechLimitSeconds, 900)
})

test("verifies Google identity claims before creating a session", async () => {
  const originalFetch = globalThis.fetch
  const now = Math.floor(Date.now() / 1000)
  globalThis.fetch = async (input) => {
    const url = new URL(String(input))
    assert.equal(url.hostname, "oauth2.googleapis.com")
    return Response.json({
      aud: "google-web-client-id",
      email: "learner@example.com",
      email_verified: "true",
      exp: String(now + 3_600),
      iat: String(now),
      iss: "https://accounts.google.com",
      name: "Learner",
      sub: "google-subject-1",
    })
  }
  try {
    const env = makeEnv()
    env.GOOGLE_CLIENT_ID = "google-web-client-id"
    const response = await worker.fetch(new Request("https://littlebylittle.jillekuipers.com/api/auth/google", {
      method: "POST",
      headers: {
        Origin: "https://littlebylittle.jillekuipers.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id_token: "mock-google-id-token-long-enough" }),
    }), env)
    assert.equal(response.status, 200)
    const body = await response.json() as { token: string; user: { id: string; email: string } }
    assert.match(body.token, /^[A-Za-z0-9_-]{43}$/u)
    assert.equal(body.user.id, "user-1")
    assert.equal(body.user.email, "learner@example.com")
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("rejects undersized uploads before querying D1", async () => {
  let batchCalled = false
  const env = makeEnv({ onBatch: () => { batchCalled = true } })
  const response = await worker.fetch(makeRequest(makeWav(3_999)), env)
  assert.equal(response.status, 400)
  assert.equal(batchCalled, false)
})

test("rejects oversized uploads before querying D1", async () => {
  let batchCalled = false
  const response = await worker.fetch(
    makeRequest(makeWav(500_001)),
    makeEnv({ onBatch: () => { batchCalled = true } }),
  )
  assert.equal(response.status, 400)
  assert.equal(batchCalled, false)
})

test("returns a friendly 429 for the per-IP limiter", async () => {
  const response = await worker.fetch(makeRequest(), makeEnv({ rateLimited: true }))
  assert.equal(response.status, 429)
  assert.match((await response.json() as { error: string }).error, /Too many attempts/u)
})

test("returns the monthly quota response when the D1 cap is reached", async () => {
  const response = await worker.fetch(makeRequest(), makeEnv({ insertChanges: 0, monthTotal: 16_200 }))
  assert.equal(response.status, 503)
  const body = await response.json() as { error: string; quotaExceeded: boolean }
  assert.equal(body.quotaExceeded, true)
  assert.match(body.error, /Monthly free speech quota reached/u)
})

test("returns the daily quota response when the IP cap is reached", async () => {
  const response = await worker.fetch(makeRequest(), makeEnv({ insertChanges: 0 }))
  assert.equal(response.status, 429)
  assert.match((await response.json() as { error: string }).error, /Daily speaking limit reached/u)
})

test("returns a friendly 429 when Azure F0 is busy", async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response("{}", { status: 429 })
  try {
    const response = await worker.fetch(makeRequest(), makeEnv())
    assert.equal(response.status, 429)
    assert.match((await response.json() as { error: string }).error, /try again in 2 seconds/u)
  } finally {
    globalThis.fetch = originalFetch
  }
})
