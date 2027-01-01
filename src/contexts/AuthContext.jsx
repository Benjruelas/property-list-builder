import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react'
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithRedirect,
  signInWithCustomToken,
  getRedirectResult,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  updateProfile,
} from 'firebase/auth'
import { auth } from '../config/firebase'
import { showToast } from '../components/ui/toast'
import { isIosStandalone } from '../utils/isIosStandalone'
import { isNativeApp } from '../utils/apiBase'
import {
  clearStoredHandoff,
  readStoredHandoff,
  startGoogleHandoff,
  storeHandoff,
  waitForGoogleHandoffCustomToken,
} from '../utils/googleHandoff'
import { nativeGoogleSignIn, nativeGoogleSignOut } from '../utils/nativeGoogleSignIn'
import { applyFirebaseSessionAndReload } from '../utils/applyFirebaseSession'
import { endAuthSession, resumeAuthSession, settleInFlightApiFetches } from '../utils/authSession'

const AuthContext = createContext({})

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

const DEV_USER = { uid: 'dev-local', email: 'dev@localhost', displayName: 'Dev User' }
const isDev = import.meta.env.DEV

/** Codes that are expected on cold open (no pending redirect) — do not toast. */
const SILENT_REDIRECT_CODES = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/no-auth-event',
  'auth/null-user',
  'auth/redirect-cancelled-by-user',
  'auth/user-cancelled',
  'auth/argument-error',
])

function googleSignInErrorMessage(error) {
  const code = error?.code || ''
  switch (code) {
    case 'auth/unauthorized-domain':
      return 'Google sign-in is not available here. Try email and password.'
    case 'auth/network-request-failed':
      return 'Network error during Google sign-in. Check your connection and try again.'
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.'
    case 'auth/operation-not-allowed':
      return 'Google sign-in is unavailable right now. Try email and password.'
    case 'auth/internal-error':
      return 'Google sign-in failed. Try again, or use email and password.'
    case 'google/cancelled':
    case 'handoff/cancelled':
      return 'Google sign-in was cancelled.'
    case 'google/timeout':
    case 'google/exchange-timeout':
    case 'google/firebase-timeout':
      return 'Google sign-in timed out. Try again.'
    case 'google/exchange-failed':
    case 'google/session-incomplete':
    case 'google/session-persist-failed':
      return 'Unable to finish Google sign-in. Try again.'
    case 'google/missing-web-client-id':
    case 'google/missing-ios-client-id':
    case 'google/no-id-token':
      return 'Google sign-in is unavailable right now. Try email and password.'
    case 'auth/invalid-credential':
    case 'auth/invalid-custom-token':
    case 'auth/invalid-id-token':
      return 'Google sign-in failed. Try again, or use email and password.'
    case 'handoff/failed':
      return 'Google sign-in failed. Try again.'
    case 'handoff/timeout':
    case 'handoff/expired':
      return 'Google sign-in timed out. Try again.'
    default:
      if (typeof error?.message === 'string' && error.message && !error.message.startsWith('Firebase:')) {
        if (/OAuth|client ID|Firebase|GIDClientID|WKWebView|Identity Toolkit|configured/i.test(error.message)) {
          return 'Google sign-in failed. Try again, or use email and password.'
        }
        return error.message
      }
      return 'Google sign-in failed. Try again, or use email and password.'
  }
}

export { googleSignInErrorMessage }

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(isDev ? DEV_USER : null)
  const [loading, setLoading] = useState(!isDev)
  const [googleHandoffPending, setGoogleHandoffPending] = useState(false)
  const [googleHandoffSafariUrl, setGoogleHandoffSafariUrl] = useState('')
  const handoffAbortRef = useRef(null)
  const signedInRef = useRef(isDev || Boolean(auth.currentUser))

  const cancelGoogleHandoff = useCallback(() => {
    handoffAbortRef.current?.abort()
    handoffAbortRef.current = null
    clearStoredHandoff()
    setGoogleHandoffPending(false)
    setGoogleHandoffSafariUrl('')
  }, [])

  const runHandoffPoll = useCallback(async (session) => {
    const controller = new AbortController()
    handoffAbortRef.current?.abort()
    handoffAbortRef.current = controller
    setGoogleHandoffPending(true)
    if (session.safariUrl) setGoogleHandoffSafariUrl(session.safariUrl)
    try {
      const customToken = await waitForGoogleHandoffCustomToken(session, {
        signal: controller.signal,
      })
      await signInWithCustomToken(auth, customToken)
    } finally {
      if (handoffAbortRef.current === controller) {
        handoffAbortRef.current = null
      }
      setGoogleHandoffPending(false)
      setGoogleHandoffSafariUrl('')
    }
  }, [])

  const signup = async (email, password, displayName) => {
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, password)

      if (displayName && userCredential.user) {
        await updateProfile(userCredential.user, { displayName })
      }

      showToast('Account created', 'success')
      return userCredential
    } catch (error) {
      let errorMessage = 'Failed to create account'
      switch (error.code) {
        case 'auth/email-already-in-use':
          errorMessage = 'This email is already registered'
          break
        case 'auth/invalid-email':
          errorMessage = 'Invalid email address'
          break
        case 'auth/weak-password':
          errorMessage = 'Password should be at least 6 characters'
          break
        default:
          errorMessage = 'Failed to create account'
      }
      showToast(errorMessage, 'error')
      throw error
    }
  }

  const login = async (email, password) => {
    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, password)
      return userCredential
    } catch (error) {
      throw error
    }
  }

  /**
   * Capacitor: Google Sign-In SDK in-app → Firebase credential.
   * iOS Home Screen PWA: PKCE handoff (top-level navigate).
   * Web: Firebase redirect.
   */
  const signInWithGoogle = async () => {
    if (isNativeApp()) {
      try {
        setGoogleHandoffPending(true)
        const session = await nativeGoogleSignIn()
        // Avoid signInWithCustomToken in WKWebView — it hangs after Google succeeds.
        // Server already exchanged the custom token; hydrate + reload.
        applyFirebaseSessionAndReload(auth, session)
        return
      } catch (error) {
        const friendly = Object.assign(new Error(googleSignInErrorMessage(error)), {
          code: error?.code || 'auth/internal-error',
        })
        throw friendly
      } finally {
        setGoogleHandoffPending(false)
      }
    }

    if (isIosStandalone()) {
      try {
        setGoogleHandoffPending(true)
        const session = await startGoogleHandoff()
        const authUrl = session.authUrl || session.safariUrl
        if (!authUrl) {
          throw Object.assign(new Error('Google sign-in did not return an authorization URL.'), {
            code: 'handoff/start-failed',
          })
        }
        storeHandoff({ ...session, safariUrl: authUrl })
        window.location.assign(authUrl)
        return
      } catch (error) {
        clearStoredHandoff()
        setGoogleHandoffPending(false)
        const friendly = Object.assign(new Error(googleSignInErrorMessage(error)), {
          code: error?.code || 'handoff/failed',
        })
        throw friendly
      }
    }

    try {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      await signInWithRedirect(auth, provider)
    } catch (error) {
      const friendly = Object.assign(new Error(googleSignInErrorMessage(error)), {
        code: error?.code || 'auth/internal-error',
      })
      throw friendly
    }
  }

  useEffect(() => {
    if (isDev) {
      setCurrentUser(DEV_USER)
      setLoading(false)
      return
    }
  }, [])

  // Resume PWA handoff after returning from Google (not used on Capacitor native).
  useEffect(() => {
    if (isDev) return undefined
    // Native uses Google Sign-In SDK; drop any leftover PWA handoff from older builds.
    if (isNativeApp()) {
      clearStoredHandoff()
      return undefined
    }
    if (!isIosStandalone()) return undefined
    const stored = readStoredHandoff()
    if (!stored) return undefined
    // Already signed in — leftover handoff must not toast on every open.
    if (auth.currentUser) {
      clearStoredHandoff()
      return undefined
    }
    let cancelled = false
    ;(async () => {
      try {
        await runHandoffPoll(stored)
      } catch (error) {
        if (cancelled || error?.code === 'handoff/cancelled') return
        if (error?.code === 'handoff/expired' || error?.code === 'handoff/timeout') {
          clearStoredHandoff()
          return
        }
        // Session restored while poll failed — do not scare the user.
        if (auth.currentUser) {
          clearStoredHandoff()
          return
        }
        showToast(googleSignInErrorMessage(error), 'error')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [runHandoffPoll])

  // Web-only: finish Firebase redirect OAuth. Capacitor never uses redirect.
  useEffect(() => {
    if (isDev) return
    if (isNativeApp()) return
    if (typeof window !== 'undefined' && /^\/auth\/google-handoff\/?$/.test(window.location.pathname)) {
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        // Wait for persisted session before treating redirect errors as failures.
        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady()
        }
        if (cancelled) return
        await getRedirectResult(auth)
      } catch (error) {
        if (cancelled) return
        const code = error?.code || ''
        if (!code || SILENT_REDIRECT_CODES.has(code)) return
        // Persisted session already restored — stale redirect noise on cold open.
        if (auth.currentUser) return
        console.error('Google redirect sign-in failed:', error)
        showToast(googleSignInErrorMessage(error), 'error')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (isDev) return
    const timeout = window.setTimeout(() => {
      setLoading((prev) => {
        if (prev) {
          console.warn('Auth initialization timed out; rendering app anyway.')
        }
        return false
      })
    }, 12000)
    return () => window.clearTimeout(timeout)
  }, [])

  const logout = async () => {
    try {
      endAuthSession()
      cancelGoogleHandoff()
      await settleInFlightApiFetches()
      if (isNativeApp()) {
        await nativeGoogleSignOut()
      }
      await signOut(auth)
      setCurrentUser(null)
    } catch (error) {
      console.error('SignOut error:', error)
      showToast('Failed to sign out', 'error')
      throw error
    }
  }

  const resetPassword = async (email) => {
    try {
      const { requestPasswordResetEmail } = await import('../utils/authPasswordReset')
      const result = await requestPasswordResetEmail(email)
      const message = result?.message || 'If an account exists for this email, a reset link has been sent.'
      showToast(message, 'success')
      return result
    } catch (error) {
      let errorMessage = 'Failed to send password reset email'
      switch (error.code) {
        case 'auth/user-not-found':
          errorMessage = 'No account found with this email'
          break
        case 'auth/invalid-email':
          errorMessage = 'Invalid email address'
          break
        case 'auth/too-many-requests':
          errorMessage = error.message
          break
        default:
          errorMessage = error.message
      }
      showToast(errorMessage, 'error')
      throw error
    }
  }

  useEffect(() => {
    if (isDev) return undefined
    let cancelled = false
    let unsubscribe = () => {}

    ;(async () => {
      // Wait for IndexedDB/local persistence before clearing authLoading.
      // Otherwise Capacitor cold starts can briefly paint Login, then remount signed-in.
      try {
        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady()
        }
      } catch {
        /* proceed with listener */
      }
      if (cancelled) return

      // Seed from persistence, then keep loading true until the first listener tick
      // so we never drop the splash between authStateReady and onAuthStateChanged.
      setCurrentUser(auth.currentUser)

      unsubscribe = onAuthStateChanged(auth, (user) => {
        if (user) resumeAuthSession()
        else if (signedInRef.current) endAuthSession()
        signedInRef.current = Boolean(user)
        setCurrentUser(user)
        setLoading(false)
      }, (error) => {
        console.error('Auth state change error:', error)
        if (signedInRef.current) endAuthSession()
        signedInRef.current = false
        setCurrentUser(null)
        setLoading(false)
      })
    })()

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const getToken = useCallback(
    () => (isDev ? Promise.resolve('dev-bypass') : (auth.currentUser?.getIdToken?.() ?? Promise.resolve(null))),
    [],
  )

  const updateDisplayName = async (displayName) => {
    const trimmed = (displayName || '').trim()
    if (isDev) {
      setCurrentUser((prev) => (prev ? { ...prev, displayName: trimmed } : prev))
      return
    }
    if (!auth.currentUser) throw new Error('Sign in required')
    await updateProfile(auth.currentUser, { displayName: trimmed || null })
    setCurrentUser({ ...auth.currentUser, displayName: trimmed })
  }

  const value = useMemo(() => ({
    currentUser,
    getToken,
    signup,
    login,
    signInWithGoogle,
    cancelGoogleHandoff,
    googleHandoffPending,
    googleHandoffSafariUrl,
    logout,
    resetPassword,
    updateDisplayName,
    loading,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [currentUser, loading, getToken, googleHandoffPending, googleHandoffSafariUrl, cancelGoogleHandoff])

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}
