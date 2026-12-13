import { beforeEach, describe, expect, it, vi } from 'vitest'

const landRecordsFetch = vi.hoisted(() => vi.fn())
const readParcelLookupCache = vi.hoisted(() => vi.fn(async () => null))
const writeParcelLookupCache = vi.hoisted(() => vi.fn(async () => {}))

vi.mock('../kvBootstrap.js', () => ({ kv: null, kvAvailable: false }))
vi.mock('../landRecordsAuth.js', () => ({ landRecordsFetch }))
vi.mock('../parcelLookupCache.js', () => ({
  readParcelLookupCache,
  writeParcelLookupCache,
  writeParcelLookupMiss: vi.fn(async () => {}),
}))
vi.mock('../auth.js', () => ({
  authenticate: async (req) => {
    if (!req.headers?.authorization) return { user: null }
    return { user: { uid: 'user-1', email: 'ada@example.com' }, allowDevBypass: false }
  },
}))

import occupancyHandler from '../../parcel-occupancy.js'
import bboxHandler from '../../parcel-bbox.js'
import parcelHandler from '../../parcel.js'
import { resetUpstreamBudgetState } from '../parcelUpstreamBudget.js'
import {
  OCCUPANCY_COUNTER_TTL_SEC,
  chicagoDay,
  occupancyDailyLimit,
  reserveOccupancyLookup,
  resetOccupancyLimitState,
} from '../occupancyLimit.js'
import { OCCUPANCY_OUT_FIELDS } from '../occupancyFields.js'

const LRID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

function lridFor(n) {
  return `aaaaaaaa-bbbb-4ccc-8ddd-${n.toString(16).padStart(12, '0')}`
}

function esri(attributes) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ features: [{ attributes }] }),
    text: async () => JSON.stringify({ features: [{ attributes }] }),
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
    end(payload) {
      if (this.body == null && payload) {
        try { this.body = JSON.parse(payload) } catch { this.body = payload }
      }
      return this
    },
  }
}

function occReq(query, ip = '203.0.113.50') {
  return {
    method: 'GET',
    headers: {
      authorization: 'Bearer test',
      'x-forwarded-for': ip,
    },
    query,
    socket: {},
  }
}

describe('tap occupancy', () => {
  beforeEach(() => {
    resetOccupancyLimitState()
    resetUpstreamBudgetState()
    landRecordsFetch.mockReset()
    readParcelLookupCache.mockReset()
    readParcelLookupCache.mockResolvedValue(null)
    writeParcelLookupCache.mockReset()
    vi.stubEnv('LANDRECORDS_API_KEY', 'test-key')
    vi.stubEnv('OCCUPANCY_DAILY_LIMIT', '')
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '100000')
    vi.stubEnv('PARCEL_DETAILS_DAILY_CAP', '100000')
    vi.stubEnv('PARCEL_DETAILS_IP_DAILY_CAP', '100000')
    vi.stubEnv('PARCEL_OFFSET_MONTH', '')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('requests only the layer fields that exist and makes one provider call on a miss', async () => {
    expect(OCCUPANCY_OUT_FIELDS).toBe('lrid,parceladdr,owneraddr,ownername,ownertype')
    expect(OCCUPANCY_OUT_FIELDS).not.toContain('homestead')
    landRecordsFetch.mockResolvedValue(esri({
      lrid: LRID,
      parceladdr: '123 Main St',
      owneraddr: 'PO Box 9',
      ownername: 'Ada Lovelace',
      ownertype: 'INDIVIDUAL',
    }))
    const res = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.10'), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.ownerOccupied).toBe('No')
    expect(res.body.cached).toBe(false)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    const [url, init] = landRecordsFetch.mock.calls[0]
    expect(url).toContain('/FeatureServer/0/query')
    expect(url).not.toContain('parcel-bbox')
    const params = new URLSearchParams(init.body)
    expect(params.get('outFields')).toBe(OCCUPANCY_OUT_FIELDS)
    expect(params.get('returnGeometry')).toBe('false')
    expect(params.get('resultRecordCount')).toBe('1')
    expect(params.get('where')).toBe(`lrid='${LRID}'`)
    expect(init.body).not.toContain('homestead')
    expect(writeParcelLookupCache).toHaveBeenCalledWith(expect.objectContaining({
      lrid: LRID,
      scope: 'occupancy',
      source: 'occupancy',
    }))
  })

  it('computes occupancy from the cache and makes zero provider calls', async () => {
    vi.stubEnv('OCCUPANCY_DAILY_LIMIT', '1')
    readParcelLookupCache.mockResolvedValueOnce({
      properties: { SITUS_ADDR: '10 Oak St', MAIL_ADDR: '10 Oak Street' },
      scope: 'full',
    })
    const hit = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.11'), hit)
    expect(hit.body).toMatchObject({ ownerOccupied: 'Yes', cached: true, limitReached: false })
    expect(landRecordsFetch).not.toHaveBeenCalled()

    readParcelLookupCache.mockResolvedValueOnce(null)
    landRecordsFetch.mockResolvedValue(esri({
      lrid: lridFor(2),
      parceladdr: '9 Side St',
      owneraddr: '9 Side St',
      ownername: 'Ada',
      ownertype: 'INDIVIDUAL',
    }))
    const miss = mockRes()
    await occupancyHandler(occReq({ lrid: lridFor(2), lat: '32.78', lng: '-96.81' }, '203.0.113.11'), miss)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    expect(miss.body.ownerOccupied).toBe('Yes')
    expect(miss.body.limitReached).toBe(false)
  })

  it('makes no provider call on the 51st uncached tap', async () => {
    expect(occupancyDailyLimit()).toBe(50)
    landRecordsFetch.mockImplementation(async () => esri({
      lrid: LRID,
      parceladdr: '1 Main St',
      owneraddr: 'PO Box 1',
      ownername: 'Ada',
      ownertype: 'INDIVIDUAL',
    }))
    for (let n = 1; n <= 50; n += 1) {
      const res = mockRes()
      await occupancyHandler(occReq({ lrid: lridFor(n), lat: '32.77', lng: '-96.8' }, '203.0.113.51'), res)
      expect(res.body.limitReached).toBe(false)
    }
    expect(landRecordsFetch).toHaveBeenCalledTimes(50)
    const blocked = mockRes()
    await occupancyHandler(occReq({ lrid: lridFor(51), lat: '32.77', lng: '-96.8' }, '203.0.113.51'), blocked)
    expect(landRecordsFetch).toHaveBeenCalledTimes(50)
    expect(blocked.statusCode).toBe(200)
    expect(blocked.body).toMatchObject({
      limitReached: true,
      ownerOccupied: null,
      note: 'Occupancy limit reached today',
    })
  })

  it('resets the counter on the next Chicago day', async () => {
    vi.stubEnv('OCCUPANCY_DAILY_LIMIT', '1')
    const stillFriday = new Date('2026-12-13T05:59:00.000Z')
    const saturday = new Date('2026-12-13T06:00:00.000Z')
    expect(chicagoDay(stillFriday)).toBe('2026-12-12')
    expect(chicagoDay(saturday)).toBe('2026-12-13')
    expect((await reserveOccupancyLookup({ uid: 'ada', now: stillFriday })).allowed).toBe(true)
    expect((await reserveOccupancyLookup({ uid: 'ada', now: stillFriday })).allowed).toBe(false)
    expect((await reserveOccupancyLookup({ uid: 'ada', now: saturday })).allowed).toBe(true)
    expect(OCCUPANCY_COUNTER_TTL_SEC).toBe(48 * 60 * 60)
  })

  it('refunds the daily count when the provider call fails', async () => {
    vi.stubEnv('OCCUPANCY_DAILY_LIMIT', '1')
    landRecordsFetch.mockRejectedValueOnce(new Error('down'))
    const first = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.70'), first)
    expect(first.statusCode).toBe(502)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    landRecordsFetch.mockResolvedValueOnce(esri({
      lrid: LRID,
      parceladdr: '1 Main St',
      owneraddr: '9 Other St',
      ownername: 'Ada',
      ownertype: 'INDIVIDUAL',
    }))
    const second = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.70'), second)
    expect(landRecordsFetch).toHaveBeenCalledTimes(2)
    expect(second.body.limitReached).toBe(false)
    expect(second.body.ownerOccupied).toBe('No')
  })

  it('does not call the provider for a negative cache hit', async () => {
    readParcelLookupCache.mockResolvedValue({ miss: true, source: 'negative' })
    const res = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.90'), res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toMatchObject({ ownerOccupied: null, cached: true, limitReached: false })
    expect(landRecordsFetch).not.toHaveBeenCalled()
  })

  it('keeps /api/parcel-bbox at 410 with no provider call', async () => {
    const res = mockRes()
    await bboxHandler({ method: 'GET', query: { west: '-96.8' }, headers: {} }, res)
    expect(res.statusCode).toBe(410)
    expect(res.body.error).toMatch(/disabled/i)
    expect(landRecordsFetch).not.toHaveBeenCalled()
  })

  it('does not serve an occupancy-only cache row as full parcel details', async () => {
    readParcelLookupCache.mockResolvedValue({
      properties: { SITUS_ADDR: '1 Main St', MAIL_ADDR: '1 Main St' },
      scope: 'occupancy',
    })
    landRecordsFetch.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ features: [] }),
    })
    const res = mockRes()
    await parcelHandler({
      method: 'GET',
      headers: { 'x-forwarded-for': '203.0.113.80' },
      query: { lat: '32.77', lng: '-96.8', lrid: LRID },
      socket: {},
    }, res)
    expect(res.headers['X-Parcel-Cache']).not.toBe('hit')
    expect(landRecordsFetch).toHaveBeenCalled()
  })
})
