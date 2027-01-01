import { initializeApp, getApps } from 'firebase/app'
import { firebaseStartupMessage } from './firebaseEnv.js'
import {
  getAuth,
  initializeAuth,
  browserLocalPersistence,
} from 'firebase/auth'
import { Capacitor } from '@capacitor/core'

function stripOrigin(value) {
  return String(value || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '')
}

/**
 * Canonical auth domain — must match Google OAuth redirect URI host (not www + apex mix).
 * Never use *.firebaseapp.com in the browser (iframes/redirects stay on our domain).
 * Never use Capacitor's capacitor://localhost host as authDomain (breaks native Google).
 */
function resolveAuthDomain() {
  const fromEnv = stripOrigin(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN)
  const isFirebaseHosted = /\.firebaseapp\.com$/i.test(fromEnv)
  const fallback = stripOrigin(import.meta.env.VITE_APP_ORIGIN) || 'knockscout.app'
  const preferred = (!fromEnv || isFirebaseHosted) ? fallback : fromEnv

  if (typeof window === 'undefined') return preferred

  const host = String(window.location.host || '')
  const isLocalHost =
    !host
    || host === 'localhost'
    || host.startsWith('localhost:')
    || host.endsWith('.local')

  // Capacitor WKWebView / local Vite — always use the real product auth domain.
  if (isLocalHost) return preferred

  // Production web: prefer same-origin host so redirects stay on knockscout.app.
  if (!fromEnv || isFirebaseHosted) return host
  return fromEnv
}

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: resolveAuthDomain(),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export const firebaseStartupError = firebaseStartupMessage(import.meta.env)

const app = firebaseStartupError
  ? null
  : (getApps().length ? getApps()[0] : initializeApp(firebaseConfig))

/**
 * Capacitor WKWebView: getAuth()+setPersistence can leave signInWithCustomToken
 * hanging forever. initializeAuth with browserLocalPersistence is the known fix,
 * and native Google still hydrates via server session tokens as a belt-and-suspenders.
 */
function createAuth(firebaseApp) {
  if (Capacitor.isNativePlatform()) {
    try {
      return initializeAuth(firebaseApp, { persistence: browserLocalPersistence })
    } catch {
      return getAuth(firebaseApp)
    }
  }
  return getAuth(firebaseApp)
}

export const auth = app ? createAuth(app) : null
