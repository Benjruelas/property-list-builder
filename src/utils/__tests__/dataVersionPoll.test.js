import { afterEach, describe, expect, it } from 'vitest'
import { fetchLeads, resetLeadsListEtag } from '../leads.js'
import { fetchPipelines, resetPipelinesListEtag } from '../pipelines.js'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  resetPipelinesListEtag()
  resetLeadsListEtag()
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

  it('treats a 200 notModified body as unchanged', async () => {
    globalThis.fetch = async () => jsonResponse({ notModified: true }, { version: '8' })
    await expect(fetchPipelines(async () => 'token')).resolves.toEqual({ notModified: true })
    await expect(fetchLeads(async () => 'token')).resolves.toEqual({ notModified: true })
  })
})
