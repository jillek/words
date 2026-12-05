import { Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'

const sessionTokenKey = 'littlebylittle-session-token'

export async function getSessionToken(): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    return (await Preferences.get({ key: sessionTokenKey })).value
  }
  try {
    return localStorage.getItem(sessionTokenKey)
  } catch {
    return null
  }
}

export async function setSessionToken(token: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Preferences.set({ key: sessionTokenKey, value: token })
  } else {
    localStorage.setItem(sessionTokenKey, token)
  }
  window.dispatchEvent(new Event('littlebylittle:session-change'))
}

export async function clearSessionToken(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Preferences.remove({ key: sessionTokenKey })
  } else {
    localStorage.removeItem(sessionTokenKey)
  }
  window.dispatchEvent(new Event('littlebylittle:session-change'))
}
