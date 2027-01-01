/**
 * Signed-in session guard for /api fetches.
 * Sign-out and page teardown do not abort in-flight requests. Mobile WebKit
 * reports each cancelled credentialed fetch as an uncaught "access control
 * checks" error (one /api/tags per sign-out, plus every in-flight
 * /api/leads?leadId=). Reload and a sign-out that races the next sign-in
 * callback open a short silence window. New requests after sign-out return
 * 401 without touching the network. In-flight responses are discarded when
 * the session generation changes. A rejection handler is attached
 * synchronously, and WebKit's extra rejection is silenced.
 */

const IGNORE_AFTER_SIGNOUT_MS = 5000

let sessionController = new AbortController()
let ignoreAuthErrorsUntil = 0
let teardownSilenceUntil = 0
let sessionGeneration = 0
let signedOut = false
let installed = false
let guardInstalled = false
let guardHandler = null
let guardTarget = null
let pageTeardownInstalled = false
let pageTeardownHandler = null
let pageTeardownTarget = null
let pageErrorInstalled = false
let pageErrorHandler = null
let pageErrorTarget = null
const inFlightApi = new Set()
const IN_FLIGHT_DRAIN_MS = 2500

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
    || /load request cancelled/i.test(message)
}

export function isIgnoredAuthSessionError(error, now = Date.now()) {
  if (now > ignoreAuthErrorsUntil) return false
  return isAbortLikeError(error)
}

/** Boot loaders should drop the result instead of logging or rethrowing. */
export function shouldIgnoreBootLoadError(error) {
  if (isAuthSessionSignedOut() || isTeardownSilenceOpen() || isIgnoredAuthSessionError(error)) return true
  return isAbortLikeError(error)
}

function signOutWindowOpen(now = Date.now()) {
  return signedOut || now <= ignoreAuthErrorsUntil
}

/** Reload and a sign-out that races the next sign-in callback. */
export function isTeardownSilenceOpen(now = Date.now()) {
  return now <= teardownSilenceUntil
}

function noteTeardownSilence(now = Date.now()) {
  const until = now + IGNORE_AFTER_SIGNOUT_MS
  if (until > teardownSilenceUntil) teardownSilenceUntil = until
}

function webKitFetchNoiseMessage(value) {
  const message = typeof value === 'string' ? value : String(value?.message || '')
  return /access control checks|load failed|failed to fetch|networkerror when attempting to fetch/i.test(message)
}

/** Console text WebKit prints when a credentialed fetch is aborted. */
export function isWebKitFetchConsoleNoise(value) {
  if (!signOutWindowOpen() && !isTeardownSilenceOpen()) return false
  return webKitFetchNoiseMessage(value)
}

/** Rejections that must not surface once this session has ended or the page is tearing down. */
export function shouldSilenceSessionRejection(error) {
  if (isTeardownSilenceOpen() && (error == null || isAbortLikeError(error))) return true
  if (!signOutWindowOpen()) return false
  if (error == null) return true
  if (isAbortLikeError(error) || webKitFetchNoiseMessage(error)) return true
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

/** Tiles and parcel reads are public and cacheable. Do not mark them no-store. */
export function isCacheablePublicApi(input) {
  const path = requestPathname(input)
  return path.startsWith('/api/tiles')
    || path.startsWith('/api/parcel')
    || path.startsWith('/api/google-tiles-proxy')
    || path.startsWith('/api/google-tiles-session')
}

function isAuthedJsonApi(input) {
  return isAppApiRequest(input) && !isPublicApiRequest(input) && !isCacheablePublicApi(input)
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
  noteTeardownSilence()
}

/**
 * Wait for wrapped /api fetches that started before sign-out. Firebase
 * sign-out cancels them, and WebKit reports that cancel as a page error.
 * New requests after endAuthSession never hit the network.
 */
export async function settleInFlightApiFetches(timeoutMs = IN_FLIGHT_DRAIN_MS) {
  const pending = [...inFlightApi].map((entry) => entry.promise).filter(Boolean)
  if (!pending.length) return
  let timer
  try {
    await Promise.race([
      Promise.allSettled(pending),
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * A reload cancels in-flight /api/leads?leadId= requests. WebKit reports each
 * one as an uncaught "access control checks" error. Opening the teardown
 * window does not abort them and does not mark the user signed out, so a
 * restored page can keep calling the API.
 */
export function notePageTeardown() {
  noteTeardownSilence()
}

/** A signed-in user is active again. API errors after this are real. */
export function resumeAuthSession() {
  if (!signedOut) return
  signedOut = false
  sessionGeneration += 1
  ignoreAuthErrorsUntil = 0
  if (sessionController.signal.aborted) sessionController = new AbortController()
}

function withoutConditionalRevalidation(input, init = {}) {
  const headers = new Headers(init.headers || {})
  headers.delete('If-None-Match')
  headers.delete('If-Modified-Since')
  if (typeof Request !== 'undefined' && input instanceof Request) {
    const requestHeaders = new Headers(input.headers)
    headers.forEach((value, key) => requestHeaders.set(key, value))
    requestHeaders.delete('If-None-Match')
    requestHeaders.delete('If-Modified-Since')
    return [new Request(input, { headers: requestHeaders, cache: 'no-store' }), { ...init, headers, cache: 'no-store' }]
  }
  return [input, { ...init, headers, cache: 'no-store' }]
}

export function installAuthSessionFetch(target = globalThis) {
  const fetchImpl = target?.fetch
  if (installed || typeof fetchImpl !== 'function' || fetchImpl.__authSession) return
  installed = true
  const original = fetchImpl.bind(target)
  const wrapped = (input, init = {}) => {
    const [nextInput, nextInit] = isAuthedJsonApi(input)
      ? withoutConditionalRevalidation(input, init)
      : [input, init]
    if (!isAppApiRequest(nextInput) || isPublicApiRequest(nextInput)) return original(nextInput, nextInit)
    const generation = sessionGeneration
    if (signedOut) return Promise.resolve(signedOutResponse())
    let request
    try {
      request = original(nextInput, nextInit)
    } catch (error) {
      if (signedOut || generation !== sessionGeneration || shouldSilenceSessionRejection(error)) {
        return Promise.resolve(signedOutResponse())
      }
      return Promise.reject(error)
    }
    if (!request || typeof request.then !== 'function') return request
    // Attach the rejection handler synchronously. An async function's await
    // is too late for WebKit: the in-flight abort rejection is already uncaught.
    // Track this same promise so sign-out can wait for it without a second
    // catch that would hide a real error before the session ends.
    const entry = { promise: null }
    inFlightApi.add(entry)
    const finish = () => { inFlightApi.delete(entry) }
    entry.promise = request.then(
      (response) => {
        finish()
        return signedOut || generation !== sessionGeneration ? signedOutResponse() : response
      },
      (error) => {
        finish()
        if (signedOut || generation !== sessionGeneration || shouldSilenceSessionRejection(error)) {
          return signedOutResponse()
        }
        throw error
      },
    )
    return entry.promise
  }
  wrapped.__authSession = true
  wrapped.__original = original
  target.fetch = wrapped
  installPageTeardownSilence(target)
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
  windowObj.addEventListener('unhandledrejection', guardHandler, true)
  installPageErrorSilence(windowObj)
}

function installPageErrorSilence(windowObj) {
  if (!windowObj || pageErrorInstalled || typeof windowObj.addEventListener !== 'function') return
  pageErrorInstalled = true
  pageErrorTarget = windowObj
  pageErrorHandler = (event) => {
    const message = event?.message || event?.error
    if (!isWebKitFetchConsoleNoise(message) && !shouldSilenceSessionRejection(event?.error)) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
  }
  windowObj.addEventListener('error', pageErrorHandler, true)
}

function installPageTeardownSilence(target) {
  const windowObj = target?.window || (typeof window !== 'undefined' ? window : null)
  if (!windowObj || pageTeardownInstalled || typeof windowObj.addEventListener !== 'function') return
  pageTeardownInstalled = true
  pageTeardownTarget = windowObj
  pageTeardownHandler = () => { notePageTeardown() }
  windowObj.addEventListener('pagehide', pageTeardownHandler)
  windowObj.addEventListener('beforeunload', pageTeardownHandler)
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
  if (guardTarget && guardHandler) guardTarget.removeEventListener('unhandledrejection', guardHandler, true)
  guardHandler = null
  guardTarget = null
  guardInstalled = false
  if (pageTeardownTarget && pageTeardownHandler) {
    pageTeardownTarget.removeEventListener('pagehide', pageTeardownHandler)
    pageTeardownTarget.removeEventListener('beforeunload', pageTeardownHandler)
  }
  pageTeardownHandler = null
  pageTeardownTarget = null
  pageTeardownInstalled = false
  if (pageErrorTarget && pageErrorHandler) {
    pageErrorTarget.removeEventListener('error', pageErrorHandler, true)
  }
  pageErrorHandler = null
  pageErrorTarget = null
  pageErrorInstalled = false
  restoreSignOutConsoleFilter(target)
  installed = false
}

/** Test helper. Drops the sign-out ignore window and starts a fresh controller. */
export function resetAuthSessionForTests(target = globalThis) {
  uninstallAuthSessionFetch(target)
  ignoreAuthErrorsUntil = 0
  teardownSilenceUntil = 0
  signedOut = false
  sessionGeneration = 0
  guardInstalled = false
  pageTeardownInstalled = false
  pageErrorInstalled = false
  inFlightApi.clear()
  if (!sessionController.signal.aborted) sessionController.abort()
  sessionController = new AbortController()
}
