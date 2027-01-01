import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map()

vi.mock('../kvBootstrap.js', () => ({
  kvAvailable: true,
  kv: {
    set: async (key, value, opts = {}) => {
      if (opts.nx && store.has(key)) return null
      store.set(key, value)
      return 'OK'
    },
    get: async (key) => store.get(key) ?? null,
  },
}))

import {
  beginIdempotent,
  finishIdempotent,
  readIdempotencyKey,
  getIdempotentResponse,
} from '../idempotency.js'

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
  }
  return res
}

describe('idempotency helpers', () => {
  beforeEach(() => {
    store.clear()
  })

  it('reads Idempotency-Key header case-insensitively', () => {
    expect(readIdempotencyKey({ headers: { 'idempotency-key': 'abc' } })).toBe('abc')
    expect(readIdempotencyKey({ headers: { 'Idempotency-Key': 'xyz' } })).toBe('xyz')
    expect(readIdempotencyKey({ headers: {} })).toBe(null)
  })

  it('replays stored responses on second claim', async () => {
    const req = { headers: { 'idempotency-key': 'k-1' } }
    const res1 = mockRes()
    const first = await beginIdempotent(req, res1, 'paths')
    expect(first.replay).toBe(false)
    await finishIdempotent(first.key, 201, { path: { id: 'p1' } })

    const res2 = mockRes()
    const second = await beginIdempotent(req, res2, 'paths')
    expect(second.replay).toBe(true)
    expect(res2.statusCode).toBe(201)
    expect(res2.body).toEqual({ path: { id: 'p1' } })
  })

  it('stores and retrieves response payloads', async () => {
    await finishIdempotent('paths:abc', 200, { ok: true })
    const cached = await getIdempotentResponse('paths:abc')
    expect(cached).toEqual({ status: 200, body: { ok: true } })
  })

  it('does not store a full lead body when photos or notes blow past the cap', async () => {
    const photo = 'z'.repeat(400_000)
    await finishIdempotent('leads:fat', 201, {
      lead: {
        id: 'lead-1',
        parcelId: 'parcel-9',
        status: 'new',
        address: '1 Main',
        notes: 'n'.repeat(20_000),
        photos: [{ data: photo }],
      },
    })
    const raw = store.get('idempotency-res:leads:fat')
    expect(raw.length).toBeLessThan(8192)
    expect(raw).not.toContain(photo.slice(0, 40))
    expect(raw).not.toContain('nnnnnnnn')
    const cached = await getIdempotentResponse('leads:fat')
    expect(cached.status).toBe(201)
    expect(cached.body.lead.id).toBe('lead-1')
    expect(cached.body.lead.address).toBe('1 Main')
    expect(cached.body.lead.photos).toBeUndefined()
    expect(cached.body.lead.notes).toBeUndefined()
  })

  it('stores lead-import results as ids instead of the created lead bodies', async () => {
    const created = Array.from({ length: 40 }, (_, i) => ({
      id: `lead-${i}`,
      notes: 'x'.repeat(8_000),
      photos: [{ data: 'y'.repeat(2_000) }],
    }))
    await finishIdempotent('leads:import-1', 200, {
      created,
      errors: [{ index: 3, message: 'bad row', lead: { notes: 'secret-lead-body' } }],
      rateLimit: { remaining: 2 },
    })
    const raw = store.get('idempotency-res:leads:import-1')
    expect(raw.length).toBeLessThan(8192)
    expect(raw).not.toContain('secret-lead-body')
    expect(raw).not.toContain('yyyy')
    const cached = await getIdempotentResponse('leads:import-1')
    expect(cached.body.createdCount).toBe(40)
    expect(cached.body.created).toHaveLength(40)
    expect(cached.body.created[0]).toEqual({ id: 'lead-0' })
    expect(cached.body.errors[0]).toEqual({ index: 3, id: null, message: 'bad row' })
    expect(cached.body.truncated).toBe(true)
  })

  it('hashes a non-lead body that is still too big after stripping', async () => {
    await finishIdempotent('misc:big', 200, { report: 'q'.repeat(20_000) })
    const cached = await getIdempotentResponse('misc:big')
    expect(cached.truncated).toBe(true)
    expect(cached.hash).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(cached).length).toBeLessThan(8192)
    expect(JSON.stringify(cached)).not.toContain('qqqq')
  })
})
