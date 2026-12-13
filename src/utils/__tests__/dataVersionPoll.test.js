import { afterEach, describe, expect, it } from 'vitest'
import { endAuthSession, resetAuthSessionForTests } from '../authSession.js'
import { fetchLeads, resetLeadsListEtag } from '../leads.js'
import { fetchPipelines, resetPipelinesListEtag } from '../pipelines.js'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  resetPipelinesListEtag()
  resetLeadsListEtag()
  resetAuthSessionForTests()
})

function jsonResponse(body, { version } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (version) headers['X-Data-Version'] = version
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => headers[name] || null },
    json: async () => body,
  }
}

describe('versioned poll', () => {
  it('sends X-Data-Version and never If-None-Match', async () => {
    const calls = []
    globalThis.fetch = async (url, init) => {
      calls.push({ url, init })
      return jsonResponse(
        String(url).includes('pipelines') ? { pipelines: [] } : { leads: [] },
        { version: '8' },
      )
    }
    await fetchPipelines(async () => 'token')
    await fetchPipelines(async () => 'token')
    await fetchLeads(async () => 'token')
    await fetchLeads(async () => 'token')
    expect(calls[0].init.headers['If-None-Match']).toBeUndefined()
    expect(calls[0].init.headers['X-Data-Version']).toBeUndefined()
    expect(calls[0].init.cache).toBe('no-store')
    expect(calls[1].init.headers['X-Data-Version']).toBe('8')
    expect(calls[1].init.headers['If-None-Match']).toBeUndefined()
    expect(calls[2].init.headers['If-None-Match']).toBeUndefined()
    expect(calls[3].init.headers['X-Data-Version']).toBe('8')
    expect(calls[3].init.cache).toBe('no-store')
  })

  it('drops an aborted or unauthorized pipelines read instead of throwing', async () => {
    const signal = { aborted: true }
    globalThis.fetch = async () => { throw new Error('should not be called') }
    await expect(fetchPipelines(async () => 'token', { signal })).resolves.toEqual([])
    await expect(fetchLeads(async () => 'token', { signal })).resolves.toEqual([])

    globalThis.fetch = async () => {
      throw new DOMException('The operation was aborted.', 'AbortError')
    }
    await expect(fetchPipelines(async () => 'token')).resolves.toEqual([])

    globalThis.fetch = async () => ({
      ok: false,
      status: 401,
      headers: { get: () => null },
      json: async () => ({ error: 'Unauthorized' }),
    })
    await expect(fetchPipelines(async () => 'token')).resolves.toEqual([])
    await expect(fetchLeads(async () => 'token')).resolves.toEqual([])
  })

  it('does not send pipelines after the token is cleared during getToken', async () => {
    let calls = 0
    globalThis.fetch = async () => {
      calls += 1
      return jsonResponse({ pipelines: [{ id: 'p1' }] })
    }
    let release
    const pendingToken = new Promise((resolve) => { release = resolve })
    const pending = fetchPipelines(() => pendingToken)
    endAuthSession()
    release('still-a-token')
    await expect(pending).resolves.toEqual([])
    expect(calls).toBe(0)
  })

  it('treats a 200 notModified body as unchanged', async () => {
    globalThis.fetch = async () => jsonResponse({ notModified: true }, { version: '8' })
    await expect(fetchPipelines(async () => 'token')).resolves.toEqual({ notModified: true })
    await expect(fetchLeads(async () => 'token')).resolves.toEqual({ notModified: true })
  })
})
