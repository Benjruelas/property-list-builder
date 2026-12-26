/**
 * Native Google Sign-In for Capacitor (iOS / Android).
 *
 * 1) Google Sign-In SDK presents the account sheet in-app
 * 2) ID token is exchanged at /api/auth-google-native for a Firebase session
 * 3) Caller hydrates Auth from the returned ID/refresh tokens (avoids WKWebView hang)
 */

import { Capacitor } from '@capacitor/core'
import { ErrorCode, GoogleSignIn } from '@capawesome/capacitor-google-sign-in'
import { resolveApiUrl } from './apiBase'

let initPromise = null

const SIGN_IN_TIMEOUT_MS = 90_000
const EXCHANGE_TIMEOUT_MS = 30_000

function webClientId() {
  return String(import.meta.env.VITE_GOOGLE_OAUTH_WEB_CLIENT_ID || '').trim()
}

function withTimeout(promise, ms, message, code = 'google/timeout') {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = window.setTimeout(() => {
      const err = new Error(message)
      err.code = code
      reject(err)
    }, ms)
  })
  return Promise.race([promise, timeout]).finally(() => {
    window.clearTimeout(timer)
  })
}

export function isNativeGoogleSignInAvailable() {
  return Capacitor.isNativePlatform() && Boolean(webClientId())
}

async function ensureInitialized() {
  if (initPromise) return initPromise
  initPromise = (async () => {
    const clientId = webClientId()
    if (!clientId) {
      const err = new Error(
        'Google sign-in is not configured. Set VITE_GOOGLE_OAUTH_WEB_CLIENT_ID before cap:sync.',
      )
      err.code = 'google/missing-web-client-id'
      throw err
    }
    console.info('[nativeGoogleSignIn] initialize', { clientIdPrefix: clientId.slice(0, 20) })
    await GoogleSignIn.initialize({ clientId })
  })().catch((err) => {
    initPromise = null
    throw err
  })
  return initPromise
}

/**
 * Present native Google Sign-In and return a Firebase session (tokens + profile).
 */
export async function nativeGoogleSignIn() {
  if (!Capacitor.isNativePlatform()) {
    const err = new Error('Native Google sign-in requires the Capacitor app.')
    err.code = 'google/not-native'
    throw err
  }

  await ensureInitialized()

  let idToken
  let email
  let displayName
  try {
    console.info('[nativeGoogleSignIn] presenting Google sheet')
    const result = await withTimeout(
      GoogleSignIn.signIn(),
      SIGN_IN_TIMEOUT_MS,
      'Google sign-in timed out waiting for Google. Try again.',
    )
    idToken = String(result?.idToken || '').trim()
    email = result?.email || undefined
    displayName = result?.displayName || undefined
    if (!idToken) {
      const err = new Error('Google did not return an ID token.')
      err.code = 'google/no-id-token'
      throw err
    }
    console.info('[nativeGoogleSignIn] got id token', { email: email || null })
  } catch (error) {
    const code = String(error?.code || '')
    if (code === 'google/timeout') throw error
    if (code === ErrorCode.SignInCanceled || /cancel/i.test(String(error?.message || ''))) {
      const err = new Error('Google sign-in was cancelled.')
      err.code = 'google/cancelled'
      throw err
    }
    if (
      code === ErrorCode.ProviderConfigurationError
      || /GIDClientID|iosClientIdMissing|ProviderConfiguration/i.test(String(error?.message || code))
    ) {
      const err = new Error(
        'iOS Google Sign-In is not configured. Check GIDClientID / URL scheme in Info.plist.',
      )
      err.code = 'google/missing-ios-client-id'
      throw err
    }
    throw error
  }

  try {
    console.info('[nativeGoogleSignIn] exchanging id token for Firebase session')
    const res = await withTimeout(
      fetch(resolveApiUrl('/api/auth-google-native'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }),
      EXCHANGE_TIMEOUT_MS,
      'KnockScout could not finish Google sign-in (network timeout). Try again.',
      'google/exchange-timeout',
    )
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.idToken || !data.refreshToken || !data.localId) {
      const err = new Error(data.error || 'Unable to finish Google sign-in.')
      err.code = 'google/exchange-failed'
      throw err
    }
    console.info('[nativeGoogleSignIn] firebase session ready', { uid: data.localId || data.uid || null })
    return {
      customToken: data.customToken,
      idToken: data.idToken,
      refreshToken: data.refreshToken,
      expiresIn: data.expiresIn,
      localId: data.localId || data.uid,
      email: data.email || email || null,
      displayName: data.displayName || displayName || null,
      photoUrl: data.photoUrl || null,
      emailVerified: Boolean(data.emailVerified),
      googleSub: data.googleSub || null,
      uid: data.uid || data.localId,
    }
  } catch (error) {
    if (error?.code?.startsWith('google/')) throw error
    const err = new Error(error?.message || 'Unable to finish Google sign-in.')
    err.code = error?.code || 'google/exchange-failed'
    throw err
  }
}

export async function nativeGoogleSignOut() {
  if (!Capacitor.isNativePlatform()) return
  try {
    await ensureInitialized()
    await GoogleSignIn.signOut()
  } catch {
    /* ignore — Firebase sign-out is the source of truth */
  }
}
