import { beforeEach, describe, expect, it, vi } from 'vitest'

const { store, getR2Object } = vi.hoisted(() => {
  const store = new Map()
  const getR2Object = vi.fn(async (key, ttlMs) => {
    const row = store.get(key)
    if (!row) return null
    if (ttlMs && row.stale) return null
    return row.body
  })
  return { store, getR2Object }
})

vi.mock('../kvBootstrap.js', () => ({ kv: null, kvAvailable: false }))

vi.mock('../r2ObjectCache.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getR2Object,
    putR2Object: vi.fn(async () => {}),
  }
})

vi.mock('../auth.js', () => ({
  authenticate: async (req) => {
    if (!req.headers?.authorization) return { user: null }
    return {
      user: { uid: 'admin-1', email: 'admin@example.com' },
      allowDevBypass: false,
    }
  },
}))

import tilesHandler from '../../tiles.js'
import bboxHandler from '../../parcel-bbox.js'
import budgetHandler from '../../parcel-budget.js'
import { bboxObjectKey, tileObjectKey } from '../parcelCachePolicy.js'
import {
  consumeUpstreamParcelCall,
  readUpstreamUsage,
  resetUpstreamBudgetState,
} from '../parcelUpstreamBudget.js'

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    sent: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    removeHeader(key) { delete this.headers[key]; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    send(payload) { this.sent = payload; return this },
    end(payload) { this.ended = payload; return this },
  }
}

function tileReq() {
  return {
    method: 'GET',
    headers: { 'x-forwarded-for': '203.0.113.9' },
    query: { z: '14', x: '1', y: '2' },
    socket: {},
  }
}

function bboxReq() {
  return {
    method: 'GET',
    headers: { 'x-forwarded-for': '203.0.113.10' },
    query: { tiles: '16/1/2' },
    socket: {},
  }
}

describe('parcel cap handlers', () => {
  beforeEach(() => {
    store.clear()
    getR2Object.mockClear()
    resetUpstreamBudgetState()
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '100')
    vi.stubEnv('PARCEL_TILE_DAILY_CAP', '100')
    vi.stubEnv('PARCEL_TILE_IP_DAILY_CAP', '100')
    vi.stubEnv('PARCEL_QUERY_MONTHLY_CAP', '100')
    vi.stubEnv('PARCEL_QUERY_DAILY_CAP', '100')
    vi.stubEnv('PARCEL_QUERY_IP_DAILY_CAP', '100')
    vi.stubEnv('LANDRECORDS_API_KEY', 'test-key')
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('NODE_ENV', 'test')
    vi.stubEnv('ADMIN_UIDS', '')
    vi.stubEnv('MIGRATE_ADMIN_UIDS', '')
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      throw new Error(`test tried to call the parcel provider: ${url}`)
    }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('does not count an R2 tile hit or call upstream', async () => {
    store.set(tileObjectKey(14, 1, 2), { body: Buffer.from('fresh-pbf'), stale: false })
    const res = mockRes()
    await tilesHandler(tileReq(), res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['X-Parcel-Cache']).toBe('r2')
    expect(Buffer.from(res.sent).toString()).toBe('fresh-pbf')
    expect(fetch).not.toHaveBeenCalled()
    expect((await readUpstreamUsage()).tile.monthlyCount).toBe(0)
  })

  it('does not count an R2 occupancy hit or call upstream', async () => {
    store.set(bboxObjectKey(16, 1, 2), {
      body: Buffer.from(JSON.stringify({ 'lrid-1': { owneraddr: '1 Main' } })),
      stale: false,
    })
    const res = mockRes()
    await bboxHandler(bboxReq(), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.occupancy['lrid-1'].owneraddr).toBe('1 Main')
    expect(fetch).not.toHaveBeenCalled()
    expect((await readUpstreamUsage()).query.monthlyCount).toBe(0)
  })

  it('returns 503 with CORS and does not call upstream when the month is spent', async () => {
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '1')
    await consumeUpstreamParcelCall({ ip: '198.51.100.4', kind: 'tile' })
    const res = mockRes()
    await tilesHandler(tileReq(), res)
    expect(res.statusCode).toBe(503)
    expect(res.body).toMatchObject({
      code: 'parcel_budget',
      scope: 'monthly',
      error: 'Parcel data is temporarily unavailable.',
      meter: 'tile',
    })
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
    expect(Number(res.headers['Retry-After'])).toBeGreaterThanOrEqual(60)
    expect(res.headers['Cache-Control']).toBe('private, no-store')
    expect(fetch).not.toHaveBeenCalled()
    expect((await readUpstreamUsage()).tile.monthlyCount).toBe(1)
  })

  it('serves a stale tile instead of calling upstream when the cap is spent', async () => {
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '1')
    store.set(tileObjectKey(14, 1, 2), { body: Buffer.from('stale-pbf'), stale: true })
    await consumeUpstreamParcelCall({ ip: '198.51.100.5', kind: 'tile' })
    const res = mockRes()
    await tilesHandler(tileReq(), res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['X-Parcel-Cache']).toBe('stale')
    expect(Buffer.from(res.sent).toString()).toBe('stale-pbf')
    expect(fetch).not.toHaveBeenCalled()
    expect((await readUpstreamUsage()).tile.monthlyCount).toBe(1)
  })

  it('returns 429 with CORS for the daily cap and does not call upstream', async () => {
    vi.stubEnv('PARCEL_QUERY_DAILY_CAP', '1')
    vi.stubEnv('PARCEL_QUERY_MONTHLY_CAP', '100')
    await consumeUpstreamParcelCall({ ip: '198.51.100.6', kind: 'bbox' })
    const res = mockRes()
    await bboxHandler(bboxReq(), res)
    expect(res.statusCode).toBe(429)
    expect(res.body).toMatchObject({
      code: 'parcel_budget',
      scope: 'daily',
    })
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
    expect(res.headers['Retry-After']).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('lets an allowlisted admin read month-to-date usage', async () => {
    vi.stubEnv('ADMIN_UIDS', 'admin@example.com')
    await consumeUpstreamParcelCall({ ip: '198.51.100.7', kind: 'tile' })
    const res = mockRes()
    await budgetHandler({
      method: 'GET',
      headers: { authorization: 'Bearer token' },
      query: {},
    }, res)
    expect(res.statusCode).toBe(200)
    expect(res.body.tile.monthlyCount).toBe(1)
    expect(res.body.tile.monthlyCap).toBe(100)
    expect(res.body.tile.dailyCap).toBe(100)
    expect(res.body.query.dailyCap).toBe(100)
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('hides usage from someone who is not on the admin allowlist', async () => {
    vi.stubEnv('ADMIN_UIDS', 'other@example.com')
    const res = mockRes()
    await budgetHandler({
      method: 'GET',
      headers: { authorization: 'Bearer token' },
      query: {},
    }, res)
    expect(res.statusCode).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })
})
