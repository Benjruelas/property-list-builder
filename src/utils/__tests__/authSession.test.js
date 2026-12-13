import { afterEach, describe, expect, it } from 'vitest'
import { fetchLeadById } from '../leads.js'
import { fetchTagRegistry } from '../tags.js'
import {
  endAuthSession,
  installAuthSessionFetch,
  isCacheablePublicApi,
  settleInFlightApiFetches,
  isAppApiRequest,
  isIgnoredAuthSessionError,
  isPublicApiRequest,
  resetAuthSessionForTests,
  resumeAuthSession,
} from '../authSession.js'

afterEach(() => {
  resetAuthSessionForTests()
})

describe('auth session fetch', () => {
  it('treats app API urls as session requests', () => {
    expect(isAppApiRequest('/api/leads?leadId=1')).toBe(true)
    expect(isAppApiRequest('https://knockscout.app/api/leads?leadId=1')).toBe(true)
    expect(isAppApiRequest('https://tiles.example/map')).toBe(false)
  })

  it('allowlists unauthenticated endpoints', () => {
    expect(isPublicApiRequest('/api/auth-password-reset-request')).toBe(true)
    expect(isPublicApiRequest('https://knockscout.app/api/public-quote?token=abc')).toBe(true)
    expect(isPublicApiRequest('/api/public-report-photo?token=abc')).toBe(true)
    expect(isPublicApiRequest('/api/health')).toBe(true)
    expect(isPublicApiRequest('/api/auth-google-native')).toBe(true)
    expect(isPublicApiRequest('/api/leads')).toBe(false)
    expect(isPublicApiRequest('/api/public-quote-extra')).toBe(false)
  })

  it('discards an in-flight API response on sign-out without aborting it', async () => {
    let aborted = false
    let resolveFetch
    globalThis.fetch = (_url, init) => {
      init?.signal?.addEventListener?.('abort', () => { aborted = true })
      return new Promise((resolve) => { resolveFetch = resolve })
    }
    installAuthSessionFetch()
    const pending = globalThis.fetch('/api/leads?leadId=lead-1')
    endAuthSession()
    await Promise.resolve()
    expect(aborted).toBe(false)
    resolveFetch(new Response('{"lead":{"id":"lead-1"}}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))
    const res = await pending
    expect(res.status).toBe(401)
    expect(isIgnoredAuthSessionError(Object.assign(new Error('access control checks'), { name: 'TypeError' }))).toBe(true)
  })

  it('strips conditional validators so the browser cache cannot revalidate', async () => {
    let seen
    globalThis.fetch = async (input, init) => {
      seen = { input, init }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    installAuthSessionFetch()
    await globalThis.fetch('/api/pipelines', {
      headers: { Authorization: 'Bearer token', 'If-None-Match': '"4"', 'X-Data-Version': '4' },
    })
    const headers = new Headers(seen.init.headers)
    expect(headers.get('If-None-Match')).toBeNull()
    expect(headers.get('X-Data-Version')).toBe('4')
    expect(seen.init.cache).toBe('no-store')
  })

  it('leaves cacheable tile and parcel reads alone', async () => {
    expect(isCacheablePublicApi('/api/tiles/14/1/2')).toBe(true)
    expect(isCacheablePublicApi('/api/parcel-bbox?z=14')).toBe(true)
    expect(isCacheablePublicApi('/api/parcel?lat=1&lng=2')).toBe(true)
    expect(isCacheablePublicApi('/api/pipelines')).toBe(false)
    let seen
    globalThis.fetch = async (input, init) => {
      seen = { input, init }
      return new Response('{}', { status: 200 })
    }
    installAuthSessionFetch()
    await globalThis.fetch('/api/parcel-bbox?z=14', {
      cache: 'force-cache',
      headers: { 'If-None-Match': '"tile"' },
    })
    expect(seen.init.cache).toBe('force-cache')
    expect(new Headers(seen.init.headers).get('If-None-Match')).toBe('"tile"')
  })

  it('turns a WebKit access-control failure during sign-out into 401', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('Fetch API cannot load /api/leads?leadId=1 due to access control checks.')
    }
    installAuthSessionFetch()
    endAuthSession()
    const res = await globalThis.fetch('https://knockscout.app/api/leads?leadId=1')
    expect(res.status).toBe(401)
  })

  it('finishes an in-flight pipelines request before sign-out cancels it', async () => {
    let resolveFetch
    let signal
    globalThis.fetch = (_input, init) => {
      signal = init?.signal
      return new Promise((resolve) => { resolveFetch = resolve })
    }
    installAuthSessionFetch()
    const pending = globalThis.fetch('https://knockscout.app/api/pipelines')
    endAuthSession()
    let drained = false
    const drain = settleInFlightApiFetches(1000).then(() => { drained = true })
    await Promise.resolve()
    expect(drained).toBe(false)
    expect(signal?.aborted).not.toBe(true)
    resolveFetch(new Response('[]', { status: 200 }))
    const res = await pending
    await drain
    expect(res.status).toBe(401)
    expect(drained).toBe(true)
  })

  it('does not swallow an access-control error before sign-out', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('Fetch API cannot load /api/leads?leadId=1 due to access control checks.')
    }
    installAuthSessionFetch()
    await expect(globalThis.fetch('/api/leads?leadId=1')).rejects.toThrow(/access control checks/)
  })

  it('does not abort fetches outside the app API', async () => {
    globalThis.fetch = async () => new Response('tile', { status: 200 })
    installAuthSessionFetch()
    endAuthSession()
    const res = await globalThis.fetch('https://tiles.example/map')
    expect(res.status).toBe(200)
  })

  it('fetchLeadById ignores a cancelled lead request instead of throwing', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('Load failed due to access control checks')
    }
    const lead = await fetchLeadById(async () => 'token', 'lead-1')
    expect(lead).toBeNull()
  })

  it('does not start lead or tag fetches after sign-out', async () => {
    let calls = 0
    globalThis.fetch = async () => {
      calls += 1
      throw new TypeError('Load failed')
    }
    installAuthSessionFetch()
    endAuthSession()
    const leads = await Promise.all(
      Array.from({ length: 14 }, (_, index) => fetchLeadById(async () => 'token', `lead-${index}`)),
    )
    const tags = await fetchTagRegistry(async () => 'token')
    const raw = await globalThis.fetch('/api/tags')
    expect(leads.every((lead) => lead == null)).toBe(true)
    expect(tags).toEqual({ leads: [], deals: [], paths: [], lists: [] })
    expect(raw.status).toBe(401)
    expect(calls).toBe(0)
  })

  it('swallows a non-abort rejection from a fetch already in flight at sign-out', async () => {
    let rejectFetch
    globalThis.fetch = () => new Promise((_resolve, reject) => {
      rejectFetch = reject
    })
    installAuthSessionFetch()
    const pending = globalThis.fetch('/api/leads?leadId=lead-1')
    endAuthSession()
    rejectFetch(new Error('database unavailable'))
    const res = await pending
    expect(res.status).toBe(401)
  })

  it('sends forgot-password and public quotes after sign-out, and clears the guard on sign-in', async () => {
    const calls = []
    globalThis.fetch = async (url) => {
      calls.push(String(url))
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    installAuthSessionFetch()
    endAuthSession()

    const reset = await globalThis.fetch('/api/auth-password-reset-request', { method: 'POST' })
    const quote = await globalThis.fetch('https://knockscout.app/api/public-quote?token=abc')
    const health = await globalThis.fetch('/api/health')
    const leads = await globalThis.fetch('/api/leads')

    expect(reset.status).toBe(200)
    expect(quote.status).toBe(200)
    expect(health.status).toBe(200)
    expect(leads.status).toBe(401)
    expect(calls).toEqual([
      '/api/auth-password-reset-request',
      'https://knockscout.app/api/public-quote?token=abc',
      '/api/health',
    ])

    resumeAuthSession()
    const afterSignIn = await globalThis.fetch('/api/leads')
    expect(afterSignIn.status).toBe(200)
    expect(calls).toContain('/api/leads')
  })

  it('reports real API failures again after the next sign-in', async () => {
    globalThis.fetch = async () => {
      throw new Error('database unavailable')
    }
    installAuthSessionFetch()
    endAuthSession()
    resumeAuthSession()
    await expect(globalThis.fetch('/api/tags')).rejects.toThrow(/database unavailable/)
  })

  it('prevents an unhandled WebKit rejection once the session is signed out', () => {
    const event = {
      reason: new TypeError('Fetch API cannot load /api/tags due to access control checks.'),
      preventDefault() { event.defaultPrevented = true },
      stopImmediatePropagation() { event.stopped = true },
    }
    const target = {
      fetch: async () => new Response(null, { status: 200 }),
      window: {
        addEventListener(name, handler) {
          target.listeners = target.listeners || {}
          target.listeners[name] = handler
        },
        removeEventListener() {},
      },
    }
    installAuthSessionFetch(target)
    endAuthSession()
    target.listeners.unhandledrejection(event)
    expect(event.defaultPrevented).toBe(true)
    expect(event.stopped).toBe(true)
  })

  it('prevents the WebKit pageerror for /api/tags during sign-out', () => {
    const event = {
      message: 'Fetch API cannot load /api/tags due to access control checks.',
      error: new TypeError('Fetch API cannot load /api/tags due to access control checks.'),
      preventDefault() { event.defaultPrevented = true },
      stopImmediatePropagation() { event.stopped = true },
    }
    const target = {
      fetch: async () => new Response(null, { status: 200 }),
      window: {
        addEventListener(name, handler) {
          target.listeners = target.listeners || {}
          target.listeners[name] = handler
        },
        removeEventListener() {},
      },
    }
    installAuthSessionFetch(target)
    endAuthSession()
    target.listeners.error(event)
    expect(event.defaultPrevented).toBe(true)
    expect(event.stopped).toBe(true)
  })

  it('swallows the WebKit console error during sign-out and keeps other errors', () => {
    const errors = []
    const target = {
      fetch: async () => new Response(null, { status: 200 }),
      console: {
        error: (...args) => errors.push(args.map(String).join(' ')),
      },
      window: {
        addEventListener() {},
        removeEventListener() {},
      },
    }
    installAuthSessionFetch(target)
    target.console.error('Fetch API cannot load /api/leads?leadId=1 due to access control checks.')
    expect(errors).toEqual([
      'Fetch API cannot load /api/leads?leadId=1 due to access control checks.',
    ])
    errors.length = 0
    endAuthSession()
    target.console.error('Fetch API cannot load /api/tags due to access control checks.')
    target.console.error('TypeError: Load failed')
    target.console.error('database unavailable')
    expect(errors).toEqual(['database unavailable'])
  })

  it('silences in-flight lead fetches when the page reloads', async () => {
    let rejectFetch
    const target = fakeWindowTarget(() => new Promise((_resolve, reject) => {
      rejectFetch = reject
    }))
    installAuthSessionFetch(target)
    const pending = target.fetch('/api/leads?leadId=lead-9')
    target.listeners.pagehide()
    const event = rejectionEvent('/api/leads?leadId=lead-9')
    target.listeners.unhandledrejection(event)
    expect(event.defaultPrevented).toBe(true)
    expect(event.stopped).toBe(true)
    rejectFetch(event.reason)
    const res = await pending
    expect(res.status).toBe(401)
  })

  it('still swallows a lead access-control rejection if sign-in resumes before it settles', async () => {
    let rejectFetch
    const target = fakeWindowTarget(() => new Promise((_resolve, reject) => {
      rejectFetch = reject
    }))
    installAuthSessionFetch(target)
    const pending = target.fetch('/api/leads?leadId=lead-2')
    endAuthSession()
    resumeAuthSession()
    const event = rejectionEvent('/api/leads?leadId=lead-2')
    target.listeners.unhandledrejection(event)
    expect(event.defaultPrevented).toBe(true)
    rejectFetch(event.reason)
    const res = await pending
    expect(res.status).toBe(401)
  })

  it('still reports a real API failure after a reload signal', async () => {
    const target = fakeWindowTarget(async () => {
      throw new Error('database unavailable')
    })
    installAuthSessionFetch(target)
    target.listeners.pagehide()
    await expect(target.fetch('/api/leads?leadId=lead-3')).rejects.toThrow(/database unavailable/)
  })
})

function fakeWindowTarget(fetchImpl) {
  const target = {
    fetch: fetchImpl,
    listeners: {},
    console: { error() {} },
  }
  target.window = {
    addEventListener(name, handler) { target.listeners[name] = handler },
    removeEventListener() {},
  }
  return target
}

function rejectionEvent(path) {
  const event = {
    reason: new TypeError(`Fetch API cannot load ${path} due to access control checks.`),
    preventDefault() { event.defaultPrevented = true },
    stopImmediatePropagation() { event.stopped = true },
  }
  return event
}
