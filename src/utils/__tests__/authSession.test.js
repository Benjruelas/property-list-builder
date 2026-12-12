import { afterEach, describe, expect, it } from 'vitest'
import { fetchLeadById } from '../leads.js'
import {
  endAuthSession,
  installAuthSessionFetch,
  isAppApiRequest,
  isIgnoredAuthSessionError,
  resetAuthSessionForTests,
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

  it('cancels in-flight API fetches on sign-out and resolves 401', async () => {
    globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }))
      })
    })
    installAuthSessionFetch()
    const pending = globalThis.fetch('/api/leads?leadId=lead-1')
    endAuthSession()
    const res = await pending
    expect(res.status).toBe(401)
    expect(isIgnoredAuthSessionError(Object.assign(new Error('access control checks'), { name: 'TypeError' }))).toBe(true)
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
})
