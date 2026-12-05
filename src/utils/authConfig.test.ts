import assert from 'node:assert/strict'
import test from 'node:test'
import { Capacitor } from '@capacitor/core'
import { fetchAuthConfig } from './authConfig'

test('loads runtime auth configuration from the web or native API URL', async () => {
  const originalFetch = globalThis.fetch
  const originalNative = Capacitor.isNativePlatform
  let url = ''
  globalThis.fetch = async (input) => {
    url = String(input)
    return Response.json({ googleClientId: 'google-web-id', appleClientId: 'apple-service-id' })
  }
  try {
    Capacitor.isNativePlatform = () => false
    assert.deepEqual(await fetchAuthConfig(), {
      googleClientId: 'google-web-id',
      appleClientId: 'apple-service-id',
    })
    assert.equal(url, '/api/auth/config')
    Capacitor.isNativePlatform = () => true
    await fetchAuthConfig()
    assert.equal(url, 'https://littlebylittle.jillekuipers.com/api/auth/config')
  } finally {
    globalThis.fetch = originalFetch
    Capacitor.isNativePlatform = originalNative
  }
})

test('reports invalid or unavailable runtime configuration', async () => {
  const originalFetch = globalThis.fetch
  try {
    globalThis.fetch = async () => Response.json({ googleClientId: 42, appleClientId: 'apple-id' })
    await assert.rejects(fetchAuthConfig(), /configuration is invalid/u)
    globalThis.fetch = async () => new Response(null, { status: 503 })
    await assert.rejects(fetchAuthConfig(), /configuration is unavailable \(503\)/u)
  } finally {
    globalThis.fetch = originalFetch
  }
})
