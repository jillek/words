import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { SignInWithApple } from '@capacitor-community/apple-sign-in'
import { GoogleSignIn } from '@capawesome/capacitor-google-sign-in'
import { useNavigate } from '@tanstack/react-router'
import { LogOut, UserRound, X } from 'lucide-react'
import { apiFetch } from '../utils/api'
import { fetchAuthConfig } from '../utils/authConfig'
import { clearSessionToken, getSessionToken, setSessionToken } from '../utils/authSession'
import './AccountMenu.css'

interface AccountUser {
  id: string
  email: string | null
  displayName: string | null
  plan: 'free' | 'pro'
}

interface AccountDetails {
  user: AccountUser
  todaySpeechUsageSeconds: number
  dailySpeechLimitSeconds: number
}

const googleClientIdOverride = import.meta.env.VITE_GOOGLE_CLIENT_ID || import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID
const appleClientIdOverride = import.meta.env.VITE_APPLE_WEB_CLIENT_ID
const googleNonceStorageKey = 'littlebylittle-google-nonce'
const appleRedirectUrl = 'https://littlebylittle.jillekuipers.com/auth/apple/callback'

function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/gu, '')
}

async function hashNonce(nonce: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/gu, '')
}

async function responseError(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null)
  return typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
    ? body.error
    : `Request failed (${response.status}).`
}

function parseAccountDetails(value: unknown): AccountDetails {
  if (
    typeof value !== 'object' || value === null ||
    !('user' in value) || typeof value.user !== 'object' || value.user === null ||
    !('id' in value.user) || typeof value.user.id !== 'string' ||
    !('plan' in value.user) || !['free', 'pro'].includes(String(value.user.plan)) ||
    !('displayName' in value.user) ||
    !('email' in value.user) ||
    !('todaySpeechUsageSeconds' in value) || typeof value.todaySpeechUsageSeconds !== 'number' ||
    !('dailySpeechLimitSeconds' in value) || typeof value.dailySpeechLimitSeconds !== 'number'
  ) {
    throw new Error('The account response was invalid.')
  }
  return {
    user: {
      id: value.user.id,
      email: typeof value.user.email === 'string' ? value.user.email : null,
      displayName: typeof value.user.displayName === 'string' ? value.user.displayName : null,
      plan: value.user.plan as AccountUser['plan'],
    },
    todaySpeechUsageSeconds: value.todaySpeechUsageSeconds,
    dailySpeechLimitSeconds: value.dailySpeechLimitSeconds,
  }
}

export default function AccountMenu() {
  const isNative = Capacitor.isNativePlatform()
  const navigate = useNavigate()
  const [account, setAccount] = useState<AccountDetails | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [configError, setConfigError] = useState('')
  const [configLoading, setConfigLoading] = useState(true)
  const [googleClientId, setGoogleClientId] = useState<string | null>(googleClientIdOverride || null)
  const [appleClientId, setAppleClientId] = useState<string | null>(appleClientIdOverride || null)
  const [googleReady, setGoogleReady] = useState(false)
  const handledGoogleRedirect = useRef(false)
  const appleAvailable = isNative || Boolean(appleClientId)

  const loadAccount = useCallback(async () => {
    const token = await getSessionToken()
    if (!token) {
      setAccount(null)
      return
    }
    const response = await apiFetch('/api/me')
    if (response.status === 401) {
      await clearSessionToken()
      setAccount(null)
      return
    }
    if (!response.ok) throw new Error(await responseError(response))
    setAccount(parseAccountDetails(await response.json()))
  }, [])

  const completeSignIn = useCallback(async (
    provider: 'apple' | 'google',
    idToken: string,
    nonce: string | null,
    displayName: string | null,
  ) => {
    const response = await apiFetch(`/api/auth/${provider}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_token: idToken, nonce, displayName }),
    })
    if (!response.ok) throw new Error(await responseError(response))
    const result: unknown = await response.json()
    if (
      typeof result !== 'object' || result === null ||
      !('token' in result) || typeof result.token !== 'string' ||
      !('user' in result) || typeof result.user !== 'object' || result.user === null ||
      !('id' in result.user) || typeof result.user.id !== 'string' ||
      !('plan' in result.user) || !['free', 'pro'].includes(String(result.user.plan))
    ) {
      throw new Error('The sign-in response was invalid.')
    }
    await setSessionToken(result.token)
    setAccount({
      user: {
        id: result.user.id,
        email: 'email' in result.user && typeof result.user.email === 'string' ? result.user.email : null,
        displayName: 'displayName' in result.user && typeof result.user.displayName === 'string'
          ? result.user.displayName
          : null,
        plan: result.user.plan as AccountUser['plan'],
      },
      todaySpeechUsageSeconds: 0,
      dailySpeechLimitSeconds: result.user.plan === 'pro' ? 3600 : 900,
    })
    setMessage('')
    setOpen(false)
  }, [])

  useEffect(() => {
    let active = true
    void loadAccount().catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'Account details are unavailable.')
    })
    return () => { active = false }
  }, [loadAccount])

  useEffect(() => {
    let active = true
    void fetchAuthConfig().then((config) => {
      if (!active) return
      setGoogleClientId(googleClientIdOverride || config.googleClientId)
      setAppleClientId(appleClientIdOverride || config.appleClientId)
    }).catch((error: unknown) => {
      if (active) setConfigError(error instanceof Error ? error.message : 'Sign-in configuration is unavailable.')
    }).finally(() => {
      if (active) setConfigLoading(false)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!googleClientId) return
    const clientId = googleClientId
    let active = true
    async function initializeGoogle() {
      await GoogleSignIn.initialize({
        clientId,
        ...(!isNative ? {
          redirectUrl: `${window.location.origin}/auth/google/callback`,
        } : {}),
      })
      if (!active) return
      setGoogleReady(true)
    }
    void initializeGoogle().catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'Google sign-in is unavailable.')
    })
    return () => { active = false }
  }, [googleClientId, isNative])

  useEffect(() => {
    if (isNative || window.location.pathname !== '/auth/google/callback' || handledGoogleRedirect.current) return
    handledGoogleRedirect.current = true
    async function completeGoogleRedirect() {
      try {
        const nonce = sessionStorage.getItem(googleNonceStorageKey)
        if (!nonce) throw new Error('Google sign-in expired. Please try again.')
        const result = await GoogleSignIn.handleRedirectCallback()
        await completeSignIn('google', result.idToken, nonce, result.displayName)
        sessionStorage.removeItem(googleNonceStorageKey)
        await navigate({ to: '/', replace: true })
      } catch (error) {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
        setOpen(true)
        setMessage(error instanceof Error ? error.message : 'Google sign-in could not be completed.')
      }
    }
    void completeGoogleRedirect()
  }, [completeSignIn, isNative, navigate])

  async function signInWithApple() {
    setBusy(true)
    setMessage('')
    try {
      const clientId = isNative ? 'com.jillekuipers.littlebylittle' : appleClientId
      if (!clientId) throw new Error('Apple sign-in is not configured.')
      const rawNonce = randomNonce()
      const nonce = isNative ? await hashNonce(rawNonce) : rawNonce
      const result = await SignInWithApple.authorize({
        clientId,
        redirectURI: appleRedirectUrl,
        scopes: 'email name',
        state: randomNonce(),
        nonce,
      })
      const name = [result.response.givenName, result.response.familyName].filter(Boolean).join(' ')
      await completeSignIn('apple', result.response.identityToken, nonce, name || null)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Apple sign-in could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  async function signInWithGoogle() {
    setBusy(true)
    setMessage('')
    try {
      const nonce = isNative ? null : randomNonce()
      if (!isNative && nonce) sessionStorage.setItem(googleNonceStorageKey, nonce)
      const result = await GoogleSignIn.signIn(nonce ? { nonce } : undefined)
      await completeSignIn('google', result.idToken, nonce, result.displayName)
      if (nonce) sessionStorage.removeItem(googleNonceStorageKey)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Google sign-in could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    setBusy(true)
    setMessage('')
    try {
      const response = await apiFetch('/api/auth/logout', { method: 'POST' })
      if (!response.ok) throw new Error(await responseError(response))
    } catch {
      setMessage('Signed out here, but the server session could not be revoked.')
    } finally {
      try {
        await clearSessionToken()
        if (googleReady) await GoogleSignIn.signOut()
        setAccount(null)
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'The local sign-in could not be cleared.')
      }
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="account-trigger"
        onClick={() => { setOpen(true); setMessage(''); void loadAccount().catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'Account details are unavailable.')) }}
        aria-label={account ? `${account.user.plan} account` : 'Sign in or continue as guest'}
      >
        <UserRound size={17} />
        <span>{account ? account.user.plan === 'pro' ? 'Pro' : 'Free' : 'Account'}</span>
      </button>
      {open && (
        <div className="account-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !busy) setOpen(false)
        }}>
          <section className="account-modal" role="dialog" aria-modal="true" aria-labelledby="account-title">
            <button type="button" className="account-modal-close" aria-label="Close account" onClick={() => setOpen(false)}>
              <X size={19} />
            </button>
            <span className="account-kicker">LITTLE BY LITTLE</span>
            <h2 id="account-title">{account ? 'Your account' : 'Practice your way'}</h2>
            {account ? (
              <>
                <p className="account-name">{account.user.displayName || account.user.email || 'Learner'}</p>
                {account.user.email && <p className="account-email">{account.user.email}</p>}
                <div className="account-plan"><span>{account.user.plan === 'pro' ? 'Pro plan' : 'Free plan'}</span><strong>{account.user.plan.toUpperCase()}</strong></div>
                <p className="account-usage">
                  {Math.floor(account.todaySpeechUsageSeconds)} of {Math.floor(account.dailySpeechLimitSeconds)} pronunciation seconds used today
                </p>
                <button type="button" className="account-secondary-button" onClick={() => void signOut()} disabled={busy}>
                  <LogOut size={16} /> Sign out
                </button>
              </>
            ) : (
              <>
                <p className="account-description">Sign in to save your account and get a larger daily pronunciation allowance. You can keep practicing as a guest.</p>
                {appleAvailable && (
                  <button type="button" className="account-provider-button" onClick={() => void signInWithApple()} disabled={busy}>
                    Continue with Apple
                  </button>
                )}
                {googleClientId && googleReady && (
                  <button type="button" className="account-provider-button account-provider-button--google" onClick={() => void signInWithGoogle()} disabled={busy}>
                    Continue with Google
                  </button>
                )}
                {!configLoading && !configError && !appleAvailable && !googleClientId && (
                  <p className="account-setup-note">Sign-in providers are not configured yet. Guest practice is ready.</p>
                )}
                <button type="button" className="account-guest-button" onClick={() => setOpen(false)} disabled={busy}>
                  Continue as guest
                </button>
              </>
            )}
            {busy && <p className="account-status" role="status">Connecting securely…</p>}
            {configError && <p className="account-error" role="alert">{configError}</p>}
            {message && <p className="account-error" role="alert">{message}</p>}
          </section>
        </div>
      )}
    </>
  )
}
