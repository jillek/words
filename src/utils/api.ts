import { Capacitor } from '@capacitor/core'
import { getSessionToken } from './authSession'

const apiBaseUrl = 'https://littlebylittle.jillekuipers.com'

export function apiUrl(path: string): string {
  if (Capacitor.isNativePlatform() && path.startsWith('/api/')) {
    return `${apiBaseUrl}${path}`
  }
  return path
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  const token = await getSessionToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  return fetch(apiUrl(path), { ...init, headers })
}
