/**
 * One AbortController for the signed-in session.
 * Sign-out aborts every in-flight /api fetch and those rejections are ignored,
 * including WebKit "access control checks" on cancelled credentialed requests.
 */

const IGNORE_AFTER_SIGNOUT_MS = 5000

let sessionController = new AbortController()
let ignoreAuthErrorsUntil = 0
let installed = false
let guardInstalled = false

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

export function isAppApiRequest(input) {
  const raw = requestUrl(input)
  if (!raw) return false
  if (raw.startsWith('/api/') || raw === '/api') return true
  try {
    const parsed = new URL(raw, 'http://local.invalid')
    return parsed.pathname === '/api' || parsed.pathname.startsWith('/api/')
  } catch {
    return raw.includes('/api/')
  }
}

function combineSignals(sessionSignal, callerSignal) {
  if (!callerSignal) return sessionSignal
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([sessionSignal, callerSignal])
  }
  if (callerSignal.aborted) return callerSignal
  const linked = new AbortController()
  const abort = () => linked.abort()
  if (sessionSignal.aborted) linked.abort()
  else sessionSignal.addEventListener('abort', abort, { once: true })
  callerSignal.addEventListener('abort', abort, { once: true })
  return linked.signal
}

/** Replace the session controller. In-flight API fetches abort and resolve as 401. */
export function endAuthSession() {
  ignoreAuthErrorsUntil = Date.now() + IGNORE_AFTER_SIGNOUT_MS
  if (!sessionController.signal.aborted) sessionController.abort()
  sessionController = new AbortController()
}

export function installAuthSessionFetch(target = globalThis) {
  const fetchImpl = target?.fetch
  if (installed || typeof fetchImpl !== 'function' || fetchImpl.__authSession) return
  installed = true
  const original = fetchImpl.bind(target)
  const wrapped = async (input, init = {}) => {
    if (!isAppApiRequest(input)) return original(input, init)
    const sessionSignal = authSessionSignal()
    const signal = combineSignals(sessionSignal, init?.signal)
    try {
      return await original(input, { ...init, signal })
    } catch (error) {
      if (sessionSignal.aborted || isIgnoredAuthSessionError(error)) {
        return signedOutResponse()
      }
      throw error
    }
  }
  wrapped.__authSession = true
  wrapped.__original = original
  target.fetch = wrapped
  installAuthSessionGuard(target)
}

function installAuthSessionGuard(target) {
  const windowObj = target?.window || (typeof window !== 'undefined' ? window : null)
  if (!windowObj || guardInstalled || typeof windowObj.addEventListener !== 'function') return
  guardInstalled = true
  windowObj.addEventListener('unhandledrejection', (event) => {
    if (!isIgnoredAuthSessionError(event?.reason)) return
    event.preventDefault?.()
  })
}

export function uninstallAuthSessionFetch(target = globalThis) {
  const current = target?.fetch
  if (current?.__original) target.fetch = current.__original
  installed = false
}

/** Test helper. Drops the sign-out ignore window and starts a fresh controller. */
export function resetAuthSessionForTests(target = globalThis) {
  uninstallAuthSessionFetch(target)
  ignoreAuthErrorsUntil = 0
  if (!sessionController.signal.aborted) sessionController.abort()
  sessionController = new AbortController()
}
