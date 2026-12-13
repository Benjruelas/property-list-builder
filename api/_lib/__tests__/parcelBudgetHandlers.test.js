import { beforeEach, describe, expect, it, vi } from 'vitest'

const { store, getR2Object, putR2Object } = vi.hoisted(() => {
  const store = new Map()
  const getR2Object = vi.fn(async (key, ttlMs) => {
    const row = store.get(key)
    if (!row) return null
    if (ttlMs && row.stale) return null
    return row.body
  })
  const putR2Object = vi.fn(async () => {})
  return { store, getR2Object, putR2Object }
})

vi.mock('../kvBootstrap.js', () => ({ kv: null, kvAvailable: false }))

vi.mock('../r2ObjectCache.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getR2Object,
    putR2Object,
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
import { bboxObjectKey, EMPTY_TILE_SECONDS, tileObjectKey } from '../parcelCachePolicy.js'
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
    putR2Object.mockClear()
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

  it('answers z17 from the parent dataset and does not call the provider', async () => {
    store.set(tileObjectKey(17, 1, 2), { body: Buffer.from('stale-z17'), stale: false })
    store.set(tileObjectKey(17, 1, 2, 'v4'), { body: Buffer.from('older-z17'), stale: false })
    store.set('tiles/17/1/2.pbf', { body: Buffer.from('legacy-z17'), stale: false })
    const res = mockRes()
    await tilesHandler({
      ...tileReq(),
      query: { z: '17', x: '1', y: '2' },
    }, res)
    expect(res.statusCode).toBe(410)
    expect(res.headers['X-Parcel-Cache']).toBe('overzoom')
    expect(res.headers['Cache-Control']).toBe(`public, max-age=${EMPTY_TILE_SECONDS}`)
    expect(res.headers['Vercel-CDN-Cache-Control']).toBe(`public, s-maxage=${EMPTY_TILE_SECONDS}`)
    expect(EMPTY_TILE_SECONDS).toBeLessThanOrEqual(60)
    expect(fetch).not.toHaveBeenCalled()
    expect(getR2Object).not.toHaveBeenCalled()
    expect(putR2Object).not.toHaveBeenCalled()
    expect((await readUpstreamUsage()).tile.monthlyCount).toBe(0)
  })

  it('copies a previous-version z16 tile forward without calling the provider', async () => {
    store.set(tileObjectKey(16, 3, 4, 'v4'), { body: Buffer.from('z16-current'), stale: false })
    const res = mockRes()
    await tilesHandler({
      ...tileReq(),
      query: { z: '16', x: '3', y: '4' },
    }, res)
    expect(res.statusCode).toBe(200)
    expect(Buffer.from(res.sent).toString()).toBe('z16-current')
    expect(fetch).not.toHaveBeenCalled()
    expect(putR2Object).toHaveBeenCalledWith(
      tileObjectKey(16, 3, 4),
      expect.any(Buffer),
      'application/x-protobuf',
    )
    expect((await readUpstreamUsage()).tile.monthlyCount).toBe(0)
  })

  it('keeps empty tile responses on a short cache', async () => {
    store.set(tileObjectKey(15, 1, 2), { body: Buffer.alloc(0), stale: false })
    const res = mockRes()
    await tilesHandler({
      ...tileReq(),
      query: { z: '15', x: '1', y: '2' },
    }, res)
    expect(res.statusCode).toBe(410)
    expect(res.headers['Cache-Control']).toBe(`public, max-age=${EMPTY_TILE_SECONDS}`)
    expect(res.headers['CDN-Cache-Control']).toBe(`public, s-maxage=${EMPTY_TILE_SECONDS}`)
    expect(res.headers['Vercel-CDN-Cache-Control']).not.toContain('stale-while-revalidate')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('returns 410 for an occupancy bbox without R2 or an upstream call', async () => {
    store.set(bboxObjectKey(16, 1, 2), {
      body: Buffer.from(JSON.stringify({ 'lrid-1': { owneraddr: '1 Main' } })),
      stale: false,
    })
    const res = mockRes()
    await bboxHandler(bboxReq(), res)
    expect(res.statusCode).toBe(410)
    expect(res.body.error).toBe('Parcel occupancy lookups are disabled')
    expect(res.headers['X-Parcel-Cache']).toBe('disabled')
    expect(fetch).not.toHaveBeenCalled()
    expect(getR2Object).not.toHaveBeenCalled()
    expect(putR2Object).not.toHaveBeenCalled()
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

  it('returns 410 for an occupancy bbox even when the query budget is spent', async () => {
    vi.stubEnv('PARCEL_QUERY_DAILY_CAP', '1')
    vi.stubEnv('PARCEL_QUERY_MONTHLY_CAP', '100')
    await consumeUpstreamParcelCall({ ip: '198.51.100.6', kind: 'bbox' })
    const before = (await readUpstreamUsage()).query.monthlyCount
    const res = mockRes()
    await bboxHandler(bboxReq(), res)
    expect(res.statusCode).toBe(410)
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
    expect(fetch).not.toHaveBeenCalled()
    expect(getR2Object).not.toHaveBeenCalled()
    expect(putR2Object).not.toHaveBeenCalled()
    expect((await readUpstreamUsage()).query.monthlyCount).toBe(before)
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

  it('counts a 5xx retry as its own tile request', async () => {
    vi.stubEnv(
      'LANDRECORDS_TILE_URL',
      'https://api.landrecords.us/pro:parcel_us@EPSG:3857x2@pbf',
    )
    let calls = 0
    fetch.mockImplementation(async () => {
      calls += 1
      if (calls === 1) return { ok: false, status: 502, text: async () => '' }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Uint8Array.from([9, 9]).buffer,
      }
    })
    const res = mockRes()
    await tilesHandler(tileReq(), res)
    expect(res.statusCode).toBe(200)
    expect(calls).toBe(2)
    expect((await readUpstreamUsage()).tile.monthlyCount).toBe(2)
  })

  it('counts the next tile URL after a 401', async () => {
    vi.stubEnv(
      'LANDRECORDS_TILE_URL',
      'https://api.landrecords.us/pro/gwc/service/tms/1.0.0/pro:parcel_us@EPSG:3857x2@pbf',
    )
    let calls = 0
    fetch.mockImplementation(async () => {
      calls += 1
      if (calls === 1) return { ok: false, status: 401, text: async () => '' }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Uint8Array.from([4]).buffer,
      }
    })
    const res = mockRes()
    await tilesHandler(tileReq(), res)
    expect(res.statusCode).toBe(200)
    expect(calls).toBe(2)
    expect((await readUpstreamUsage()).tile.monthlyCount).toBe(2)
  })

  it('does not latch tiles for the month on a non-JSON 429', async () => {
    vi.stubEnv(
      'LANDRECORDS_TILE_URL',
      'https://api.landrecords.us/pro:parcel_us@EPSG:3857x2@pbf',
    )
    fetch.mockImplementation(async () => ({
      ok: false,
      status: 429,
      text: async () => 'slow down',
    }))
    const first = mockRes()
    await tilesHandler(tileReq(), first)
    expect(first.statusCode).toBe(429)
    expect(first.body.scope).toBe('burst')
    const second = mockRes()
    await tilesHandler(tileReq(), second)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect((await readUpstreamUsage()).tile.monthlyCount).toBe(2)
  })

  it('latches tiles when the 429 body names PARCEL_TILE_VECTOR', async () => {
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '80')
    vi.stubEnv(
      'LANDRECORDS_TILE_URL',
      'https://api.landrecords.us/pro:parcel_us@EPSG:3857x2@pbf',
    )
    fetch.mockImplementation(async () => ({
      ok: false,
      status: 429,
      text: async () => JSON.stringify({
        meter: 'PARCEL_TILE_VECTOR',
        error: 'over its monthly limit',
      }),
    }))
    const first = mockRes()
    await tilesHandler(tileReq(), first)
    expect(first.statusCode).toBe(503)
    expect(first.body.scope).toBe('monthly')
    const second = mockRes()
    await tilesHandler(tileReq(), second)
    expect(second.statusCode).toBe(503)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect((await readUpstreamUsage()).tile.monthlyCount).toBe(80)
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
