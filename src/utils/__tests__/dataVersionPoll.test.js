import { afterEach, describe, expect, it } from 'vitest'
import { endAuthSession, resetAuthSessionForTests } from '../authSession.js'
import { fetchLeads, resetLeadsListEtag } from '../leads.js'
import { fetchPipelines, resetPipelinesListEtag, runPipelineBoot } from '../pipelines.js'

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

  it('shares one in-flight leads list fetch across callers', async () => {
    let calls = 0
    let release
    const gate = new Promise((resolve) => { release = resolve })
    globalThis.fetch = async () => {
      calls += 1
      await gate
      return jsonResponse({ leads: [{ id: 'a' }] }, { version: '3' })
    }
    const first = fetchLeads(async () => 'token')
    const second = fetchLeads(async () => 'token')
    release()
    const [a, b] = await Promise.all([first, second])
    expect(calls).toBe(1)
    expect(a).toEqual([{ id: 'a' }])
    expect(b).toEqual(a)
    await fetchLeads(async () => 'token')
    expect(calls).toBe(2)
  })

  it('drops an aborted or unauthorized pipelines read instead of throwing', async () => {
    const signal = { aborted: true }
    globalThis.fetch = async () => { throw new Error('should not be called') }
    await expect(fetchPipelines(async () => 'token', { signal })).resolves.toBeNull()
    await expect(fetchLeads(async () => 'token', { signal })).resolves.toBeNull()

    globalThis.fetch = async () => {
      throw new DOMException('The operation was aborted.', 'AbortError')
    }
    await expect(fetchPipelines(async () => 'token')).resolves.toBeNull()

    globalThis.fetch = async () => ({
      ok: false,
      status: 401,
      headers: { get: () => null },
      json: async () => ({ error: 'Unauthorized' }),
    })
    await expect(fetchPipelines(async () => 'token')).resolves.toBeNull()
    await expect(fetchLeads(async () => 'token')).resolves.toBeNull()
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
    await expect(pending).resolves.toBeNull()
    expect(calls).toBe(0)
  })

  it('does not create a pipeline when the boot read is cancelled or fails', async () => {
    let creates = 0
    const ensure = async () => {
      creates += 1
      return { id: 'should-not-run' }
    }
    globalThis.fetch = async () => {
      throw new DOMException('Load request cancelled', 'AbortError')
    }
    const cancelled = await runPipelineBoot(async () => 'token', { onEnsure: ensure })
    expect(cancelled.action).toBe('abort')
    expect(cancelled.created).toBe(0)

    globalThis.fetch = async () => {
      throw new Error('socket hang up')
    }
    const failed = await runPipelineBoot(async () => 'token', { onEnsure: ensure })
    expect(failed.action).toBe('error')
    expect(failed.created).toBe(0)
    expect(creates).toBe(0)
  })

  it('creates exactly one pipeline for a successful empty list', async () => {
    let creates = 0
    globalThis.fetch = async () => jsonResponse({ pipelines: [] })
    const outcome = await runPipelineBoot(async () => 'token', {
      onEnsure: async () => {
        creates += 1
        return { id: 'pipe_user_1', deals: [] }
      },
    })
    expect(creates).toBe(1)
    expect(outcome.created).toBe(1)
    expect(outcome.pipeline.id).toBe('pipe_user_1')

    globalThis.fetch = async () => jsonResponse({ pipelines: [{ id: 'pipe_user_1' }] })
    const again = await runPipelineBoot(async () => 'token', {
      onEnsure: async () => {
        creates += 1
        return { id: 'pipe_user_2' }
      },
    })
    expect(again.action).toBe('loaded')
    expect(again.created).toBe(0)
    expect(creates).toBe(1)
  })

  it('treats a 200 notModified body as unchanged', async () => {
    globalThis.fetch = async () => jsonResponse({ notModified: true }, { version: '8' })
    await expect(fetchPipelines(async () => 'token')).resolves.toEqual({ notModified: true })
    await expect(fetchLeads(async () => 'token')).resolves.toEqual({ notModified: true })
  })
})
