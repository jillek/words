import assert from 'node:assert/strict'
import test from 'node:test'
import { createMemoryHistory } from '@tanstack/react-router'
import App from './App'
import { router } from './router'

test('matches the Google callback to the app', async () => {
  router.update({ history: createMemoryHistory({ initialEntries: ['/auth/google/callback#id_token=test'] }) })
  await router.load()
  const match = router.state.matches.at(-1)
  assert.equal(match?.routeId, '/auth/google/callback')
  assert.equal(router.routesById['/auth/google/callback'].options.component, App)
})
