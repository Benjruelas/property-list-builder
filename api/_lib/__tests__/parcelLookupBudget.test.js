import { beforeEach, describe, expect, it, vi } from 'vitest'

const landRecordsFetch = vi.hoisted(() => vi.fn())

vi.mock('../kvBootstrap.js', () => ({ kv: null, kvAvailable: false }))
vi.mock('../landRecordsAuth.js', () => ({ landRecordsFetch }))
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
    vi.stubEnv('LANDRECORDS_API_KEY', 'test-key')
    vi.stubEnv('PARCEL_LOOKUP_MONTHLY_CAP', '')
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
    expect(usage.lookupMonthlyCount).toBe(1)
    expect(usage.lookupDailyCount).toBe(1)
    expect(usage.lookupMonthlyCap).toBeNull()
    expect(usage.monthlyCount).toBe(0)
  })

  it('counts each WFS attempt when the first response is empty', async () => {
    landRecordsFetch
      .mockResolvedValueOnce(jsonResponse({ features: [] }))
      .mockResolvedValueOnce(jsonResponse({
        features: [{ properties: { lrid: LRID, ownername: 'Ada' } }],
      }))
    const res = mockRes()
    await parcelHandler(parcelReq({ lat: '32.7', lng: '-96.8', lrid: LRID }), res)
    expect(res.statusCode).toBe(200)
    expect(landRecordsFetch).toHaveBeenCalledTimes(2)
    expect((await readUpstreamUsage()).lookupMonthlyCount).toBe(2)
  })

  it('does not call the provider once PARCEL_LOOKUP_MONTHLY_CAP is spent', async () => {
    vi.stubEnv('PARCEL_LOOKUP_MONTHLY_CAP', '1')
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
      scope: 'lookup',
      error: 'Parcel data is temporarily unavailable.',
    })
    expect(second.headers['Access-Control-Allow-Origin']).toBe('*')
    expect(Number(second.headers['Retry-After'])).toBeGreaterThanOrEqual(60)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    expect((await readUpstreamUsage()).lookupMonthlyCount).toBe(1)
  })

  it('includes lookup usage on the admin read', async () => {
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
    expect(res.body.lookupMonthlyCount).toBe(1)
    expect(res.body.lookupDailyCount).toBe(1)
    expect(res.body.lookupMonthlyCap).toBeNull()
  })
})
