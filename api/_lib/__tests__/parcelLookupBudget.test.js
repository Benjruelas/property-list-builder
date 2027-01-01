import { beforeEach, describe, expect, it, vi } from 'vitest'

const landRecordsFetch = vi.hoisted(() => vi.fn())
const readParcelLookupCache = vi.hoisted(() => vi.fn(async () => null))
const writeParcelLookupCache = vi.hoisted(() => vi.fn(async () => {}))
const writeParcelLookupMiss = vi.hoisted(() => vi.fn(async () => {}))

vi.mock('../kvBootstrap.js', () => ({ kv: null, kvAvailable: false }))
vi.mock('../landRecordsAuth.js', () => ({ landRecordsFetch }))
vi.mock('../parcelLookupCache.js', () => ({
  readParcelLookupCache,
  writeParcelLookupCache,
  writeParcelLookupMiss,
}))
vi.mock('../auth.js', () => ({
  authenticate: async (req) => {
    if (!req.headers?.authorization) return { user: null }
    return { user: { uid: 'admin-1', email: 'admin@example.com' }, allowDevBypass: false }
  },
}))

import parcelHandler from '../../parcel.js'
import budgetHandler from '../../parcel-budget.js'
import { readUpstreamUsage, resetUpstreamBudgetState } from '../parcelUpstreamBudget.js'

const LRID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  }
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    removeHeader(key) { delete this.headers[key]; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

function parcelReq(query) {
  return {
    method: 'GET',
    headers: { 'x-forwarded-for': '203.0.113.20' },
    query,
    socket: {},
  }
}

describe('parcel lookup provider counting', () => {
  beforeEach(() => {
    resetUpstreamBudgetState()
    landRecordsFetch.mockReset()
    readParcelLookupCache.mockReset()
    readParcelLookupCache.mockResolvedValue(null)
    writeParcelLookupCache.mockReset()
    writeParcelLookupMiss.mockReset()
    vi.stubEnv('LANDRECORDS_API_KEY', 'test-key')
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '')
    vi.stubEnv('PARCEL_DETAILS_DAILY_CAP', '100')
    vi.stubEnv('PARCEL_DETAILS_IP_DAILY_CAP', '100')
    vi.stubEnv('PARCEL_QUERY_MONTHLY_CAP', '100')
    vi.stubEnv('PARCEL_QUERY_DAILY_CAP', '100')
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('NODE_ENV', 'test')
    vi.stubEnv('ADMIN_UIDS', 'admin@example.com')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('counts one point lookup and leaves the tile budget untouched', async () => {
    landRecordsFetch.mockResolvedValue(jsonResponse({
      features: [{ properties: { ownername: 'Ada' } }],
    }))
    const res = mockRes()
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8' }), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.properties.ownername).toBe('Ada')
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    const usage = await readUpstreamUsage()
    expect(usage.details.monthlyCount).toBe(1)
    expect(usage.details.dailyCount).toBe(1)
    expect(usage.tile.monthlyCount).toBe(0)
    expect(usage.query.monthlyCount).toBe(0)
  })

  it('uses one GetFeatureInfo and does not POST a WFS lrid filter', async () => {
    landRecordsFetch.mockResolvedValueOnce(jsonResponse({
      features: [{ properties: { lrid: LRID, ownername: 'Ada' } }],
    }))
    const res = mockRes()
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8', lrid: LRID }), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.properties.ownername).toBe('Ada')
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    const calls = landRecordsFetch.mock.calls.map((call) => JSON.stringify(call))
    expect(calls.some((body) => body.includes('cql_filter'))).toBe(false)
    expect(calls.some((body) => body.includes('PropertyIsEqualTo'))).toBe(false)
    expect(calls[0]).toContain('GetFeatureInfo')
    expect(calls[0]).not.toContain('/pro/wfs')
    expect((await readUpstreamUsage()).details.monthlyCount).toBe(1)
    expect((await readUpstreamUsage()).query.monthlyCount).toBe(0)
  })

  it('does not call the provider when the attribute cache hits', async () => {
    readParcelLookupCache.mockResolvedValueOnce({
      properties: { ownername: 'Cached' },
      source: 'cache',
    })
    const res = mockRes()
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8', lrid: LRID }), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.properties.ownername).toBe('Cached')
    expect(res.body.source).toBe('cache')
    expect(landRecordsFetch).not.toHaveBeenCalled()
    expect((await readUpstreamUsage()).details.monthlyCount).toBe(0)
  })

  it('does not call the provider once the details cap is spent', async () => {
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '1')
    landRecordsFetch.mockResolvedValue(jsonResponse({
      features: [{ properties: { ownername: 'Ada' } }],
    }))
    const first = mockRes()
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8' }), first)
    expect(first.statusCode).toBe(200)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)

    const second = mockRes()
    await parcelHandler(parcelReq({ lat: '32.71', lng: '-96.81' }), second)
    expect(second.statusCode).toBe(503)
    expect(second.body).toMatchObject({
      code: 'parcel_budget',
      scope: 'monthly',
      meter: 'details',
      error: 'More details are unavailable right now.',
    })
    expect(second.headers['Access-Control-Allow-Origin']).toBe('*')
    expect(Number(second.headers['Retry-After'])).toBeGreaterThanOrEqual(60)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    expect((await readUpstreamUsage()).details.monthlyCount).toBe(1)
  })

  it('includes lookup usage on the admin read', async () => {
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '')
    vi.stubEnv('PARCEL_QUERY_MONTHLY_CAP', '')
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '')
    landRecordsFetch.mockResolvedValue(jsonResponse({
      features: [{ properties: { ownername: 'Ada' } }],
    }))
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8' }), mockRes())
    const res = mockRes()
    await budgetHandler({
      method: 'GET',
      headers: { authorization: 'Bearer token' },
      query: {},
    }, res)
    expect(res.statusCode).toBe(200)
    expect(res.body.details.monthlyCount).toBe(1)
    expect(res.body.details.dailyCount).toBe(1)
    expect(res.body.details.monthlyCap).toBe(19000)
    expect(res.body.tile.monthlyCap).toBe(95000)
    expect(res.body.query.monthlyCap).toBe(9500)
  })

  it('latches details when Landstats returns 429 and does not call again', async () => {
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '50')
    landRecordsFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: async () => JSON.stringify({ meter: 'PARCEL_DETAILS', error: 'over' }),
    })
    const first = mockRes()
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8' }), first)
    expect(first.statusCode).toBe(503)
    expect(first.body.meter).toBe('details')
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)

    const second = mockRes()
    await parcelHandler(parcelReq({ lat: '32.71', lng: '-96.81' }), second)
    expect(second.statusCode).toBe(503)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    expect((await readUpstreamUsage()).details.monthlyCount).toBe(50)
  })

  it('backs off a non-JSON 429 without pinning the month', async () => {
    landRecordsFetch.mockResolvedValue({
      ok: false,
      status: 429,
      text: async () => '<html>rate limit</html>',
    })
    const first = mockRes()
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8' }), first)
    expect(first.statusCode).toBe(429)
    expect(first.body.scope).toBe('burst')
    expect(first.headers['Retry-After']).toBe('60')
    const second = mockRes()
    await parcelHandler(parcelReq({ lat: '32.71', lng: '-96.81' }), second)
    expect(landRecordsFetch).toHaveBeenCalledTimes(2)
    expect((await readUpstreamUsage()).details.monthlyCount).toBe(2)
  })

  it('caches an empty detail lookup so the next click does not call Landstats', async () => {
    landRecordsFetch.mockResolvedValue(jsonResponse({ features: [] }))
    const first = mockRes()
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8', lrid: LRID }), first)
    expect(first.statusCode).toBe(200)
    expect(first.body.properties).toBeNull()
    expect(first.headers['X-Parcel-Cache']).toBe('negative')
    expect(writeParcelLookupMiss).toHaveBeenCalledWith(expect.objectContaining({
      lrid: LRID,
      lat: 32.7,
      lng: -96.8,
    }))
    const spent = landRecordsFetch.mock.calls.length
    expect(spent).toBeGreaterThan(0)
    readParcelLookupCache.mockResolvedValue({ miss: true })
    const second = mockRes()
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8', lrid: LRID }), second)
    expect(second.statusCode).toBe(200)
    expect(second.body).toEqual({ properties: null, source: 'negative' })
    expect(landRecordsFetch).toHaveBeenCalledTimes(spent)
    expect(spent).toBe(2)
    expect((await readUpstreamUsage()).details.monthlyCount).toBe(1)
    expect((await readUpstreamUsage()).query.monthlyCount).toBe(1)
  })
})
