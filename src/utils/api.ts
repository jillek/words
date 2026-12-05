import { Capacitor } from '@capacitor/core'

const apiBaseUrl = 'https://littlebylittle.jillekuipers.com'

export function apiUrl(path: string): string {
  if (Capacitor.isNativePlatform() && path.startsWith('/api/')) {
    return `${apiBaseUrl}${path}`
  }
  return path
}
