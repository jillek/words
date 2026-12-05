import { apiUrl } from './api'

export interface AuthConfig {
  googleClientId: string | null
  appleClientId: string
}

export async function fetchAuthConfig(): Promise<AuthConfig> {
  const response = await fetch(apiUrl('/api/auth/config'))
  if (!response.ok) throw new Error(`Sign-in configuration is unavailable (${response.status}).`)
  const config: unknown = await response.json()
  if (
    typeof config !== 'object' || config === null ||
    !('googleClientId' in config) ||
    !(config.googleClientId === null || typeof config.googleClientId === 'string') ||
    !('appleClientId' in config) || typeof config.appleClientId !== 'string' || !config.appleClientId
  ) {
    throw new Error('Sign-in configuration is invalid.')
  }
  return { googleClientId: config.googleClientId, appleClientId: config.appleClientId }
}
