/**
 * Signed-in session guard for /api fetches.
 * Sign-out does not abort in-flight requests. Mobile WebKit reports each
 * aborted credentialed fetch as an uncaught "access control checks" error
 * (one /api/tags per sign-out, plus every in-flight /api/leads?leadId=).
 * New requests return 401 without touching the network. In-flight responses
 * are discarded when the session generation changes. A rejection handler is
 * attached synchronously, and WebKit's extra rejection is silenced.
 */

const IGNORE_AFTER_SIGNOUT_MS = 5000

let sessionController = new AbortController()
let ignoreAuthErrorsUntil = 0
let sessionGeneration = 0
let signedOut = false
let installed = false
let guardInstalled = false
let guardHandler = null
let guardTarget = null

export function authSessionGeneration() {
  return sessionGeneration
}

export function isAuthSessionSignedOut() {
  return signedOut
}

export function authSessionSignal() {
  return sessionController.signal
}

export function isAbortLikeError(error) {
  const name = String(error?.name || '')
  const message = String(error?.message || error || '')
  return name === 'AbortError'
    || /abort/i.test(name)
    || /abort/i.test(message)
    || /access control/i.test(message)
    || /load failed/i.test(message)
    || /failed to fetch/i.test(message)
    || /networkerror/i.test(message)
}

export function isIgnoredAuthSessionError(error, now = Date.now()) {
  if (now > ignoreAuthErrorsUntil) return false
  return isAbortLikeError(error)
}

function signOutWindowOpen(now = Date.now()) {
  return signedOut || now <= ignoreAuthErrorsUntil
}

/** Console text WebKit prints when a credentialed fetch is aborted. */
export function isWebKitFetchConsoleNoise(value) {
  if (!signOutWindowOpen()) return false
  const message = typeof value === 'string' ? value : String(value?.message || '')
  return /access control checks|load failed|failed to fetch|networkerror when attempting to fetch/i.test(message)
}

/** Rejections that must not surface once this session has ended. */
export function shouldSilenceSessionRejection(error) {
  if (!signOutWindowOpen()) return false
  if (error == null) return true
  if (isAbortLikeError(error) || isWebKitFetchConsoleNoise(error)) return true
  const name = String(error?.name || '')
  return name === 'TypeError' || name === 'AbortError' || name === 'NetworkError' || name === 'DOMException'
}

function signedOutResponse() {
  return new Response(JSON.stringify({ error: 'Signed out' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  })
}

function requestUrl(input) {
  if (typeof input === 'string') return input
  if (input && typeof input.url === 'string') return input.url
  return ''
}

function requestPathname(input) {
  const raw = requestUrl(input)
  if (!raw) return ''
  try {
    return new URL(raw, 'http://local.invalid').pathname
  } catch {
    const query = raw.indexOf('?')
    return query === -1 ? raw : raw.slice(0, query)
  }
}

export function isAppApiRequest(input) {
  const pathname = requestPathname(input)
  if (pathname === '/api' || pathname.startsWith('/api/')) return true
  const raw = requestUrl(input)
  return raw.includes('/api/')
}

/**
 * Routes that succeed without a Firebase session. The sign-out guard must not
 * answer these with a synthetic 401, or forgot-password, public quotes, and
 * the next Google sign-in fail until the app is relaunched.
 */
const PUBLIC_API_PATHS = new Set([
  '/api/auth-password-reset-request',
  '/api/auth-google-handoff',
  '/api/auth-google-native',
  '/api/auth-google-oauth-callback',
  '/api/firebase-auth-proxy',
  '/api/firebase-init',
  '/api/public-quote',
  '/api/public-form',
  '/api/public-report',
  '/api/public-report-photo',
  '/api/health',
  '/api/share-landing',
  '/api/share-card',
  '/api/google-business-callback',
])

export function isPublicApiRequest(input) {
  return PUBLIC_API_PATHS.has(requestPathname(input))
}

/**
 * End the session without aborting in-flight fetches. WebKit turns those
 * aborts into uncaught "access control checks" errors. Callers ignore the
 * body because the generation no longer matches.
 */
export function endAuthSession() {
  signedOut = true
  sessionGeneration += 1
  ignoreAuthErrorsUntil = Date.now() + IGNORE_AFTER_SIGNOUT_MS
}

/** A signed-in user is active again. API errors after this are real. */
export function resumeAuthSession() {
  if (!signedOut) return
  signedOut = false
  sessionGeneration += 1
  ignoreAuthErrorsUntil = 0
  if (sessionController.signal.aborted) sessionController = new AbortController()
}

export function installAuthSessionFetch(target = globalThis) {
  const fetchImpl = target?.fetch
  if (installed || typeof fetchImpl !== 'function' || fetchImpl.__authSession) return
  installed = true
  const original = fetchImpl.bind(target)
  const wrapped = (input, init = {}) => {
    if (!isAppApiRequest(input) || isPublicApiRequest(input)) return original(input, init)
    const generation = sessionGeneration
    if (signedOut) return Promise.resolve(signedOutResponse())
    let request
    try {
      request = original(input, init)
    } catch (error) {
      if (signedOut || generation !== sessionGeneration || shouldSilenceSessionRejection(error)) {
        return Promise.resolve(signedOutResponse())
      }
      return Promise.reject(error)
    }
    if (!request || typeof request.then !== 'function') return request
    // Attach the rejection handler synchronously. An async function's await
    // is too late for WebKit: the in-flight abort rejection is already uncaught.
    return request.then(
      (response) => (signedOut || generation !== sessionGeneration ? signedOutResponse() : response),
      (error) => {
        if (signedOut || generation !== sessionGeneration || shouldSilenceSessionRejection(error)) {
          return signedOutResponse()
        }
        throw error
      },
    )
  }
  wrapped.__authSession = true
  wrapped.__original = original
  target.fetch = wrapped
  installAuthSessionGuard(target)
  installSignOutConsoleFilter(target)
}

function installAuthSessionGuard(target) {
  const windowObj = target?.window || (typeof window !== 'undefined' ? window : null)
  if (!windowObj || guardInstalled || typeof windowObj.addEventListener !== 'function') return
  guardInstalled = true
  guardTarget = windowObj
  guardHandler = (event) => {
    if (!shouldSilenceSessionRejection(event?.reason) && !isIgnoredAuthSessionError(event?.reason)) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
  }
  windowObj.addEventListener('unhandledrejection', guardHandler)
}

function installSignOutConsoleFilter(target) {
  const consoleObj = target?.console || globalThis.console
  if (!consoleObj || typeof consoleObj.error !== 'function' || consoleObj.error.__authSessionFilter) return
  const original = consoleObj.error.bind(consoleObj)
  const filtered = (...args) => {
    if (args.some((arg) => isWebKitFetchConsoleNoise(arg))) return
    original(...args)
  }
  filtered.__authSessionFilter = true
  filtered.__original = original
  consoleObj.error = filtered
}

function restoreSignOutConsoleFilter(target) {
  const consoleObj = target?.console || globalThis.console
  const current = consoleObj?.error
  if (typeof current?.__original === 'function') consoleObj.error = current.__original
}

export function uninstallAuthSessionFetch(target = globalThis) {
  const current = target?.fetch
  if (current?.__original) target.fetch = current.__original
  if (guardTarget && guardHandler) guardTarget.removeEventListener('unhandledrejection', guardHandler)
  guardHandler = null
  guardTarget = null
  guardInstalled = false
  restoreSignOutConsoleFilter(target)
  installed = false
}

/** Test helper. Drops the sign-out ignore window and starts a fresh controller. */
export function resetAuthSessionForTests(target = globalThis) {
  uninstallAuthSessionFetch(target)
  ignoreAuthErrorsUntil = 0
  signedOut = false
  sessionGeneration = 0
  guardInstalled = false
  if (!sessionController.signal.aborted) sessionController.abort()
  sessionController = new AbortController()
}
