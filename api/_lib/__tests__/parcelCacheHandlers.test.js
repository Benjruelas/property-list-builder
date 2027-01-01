import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE_LRID, SAMPLE_PARCEL_PROPERTIES, upstreamCalls, upstreamOverrides } from './msw/upstreamState.js'
import { resetParcelCacheForTests } from '../parcelCache.js'
import {
  OCCUPANCY_DAILY_CAP,
  readOccupancyMissCount,
  recordOccupancyMiss,
  resetOccupancyCapForTests,
} from '../parcelOccupancyCap.js'

const authenticate = vi.fn()

vi.mock('../auth.js', () => ({
  authenticate: (...args) => authenticate(...args),
}))

vi.mock('../rateLimit.js', () => ({
  enforceIpRateLimit: async () => false,
}))

import parcelHandler from '../../parcel.js'
import parcelBboxHandler from '../../parcel-bbox.js'

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

function signedIn(uid = 'user-1') {
  authenticate.mockResolvedValue({ user: { uid, email: `${uid}@example.com` } })
}

function anonymous() {
  authenticate.mockResolvedValue({ user: null })
}

const AUTH_REQ = { authorization: 'Bearer test-token' }

describe('parcel shared cache', () => {
  const env = { ...process.env }

  beforeEach(() => {
    process.env.LANDRECORDS_API_KEY = 'test-landrecords-key'
    delete process.env.PARCEL_CACHE_ENABLED
    authenticate.mockReset()
    resetParcelCacheForTests()
    resetOccupancyCapForTests()
    signedIn()
  })

  afterEach(() => {
    process.env = { ...env }
  })

  it('stores a parcel-detail miss and serves the next request from cache', async () => {
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: { lat: '32.54', lng: '-97.32', lrid: SAMPLE_LRID },
    }

    const miss = mockRes()
    await parcelHandler(req, miss)
    expect(miss.statusCode).toBe(200)
    expect(miss.body.properties.ownername).toBe(SAMPLE_PARCEL_PROPERTIES.ownername)
    expect(miss.headers['X-Parcel-Cache']).toBe('miss')
    const callsAfterMiss = upstreamCalls.landRecords
    expect(callsAfterMiss).toBeGreaterThan(0)

    const hit = mockRes()
    await parcelHandler(req, hit)
    expect(hit.statusCode).toBe(200)
    expect(hit.body.properties.ownername).toBe(SAMPLE_PARCEL_PROPERTIES.ownername)
    expect(hit.headers['X-Parcel-Cache']).toBe('hit')
    expect(upstreamCalls.landRecords).toBe(callsAfterMiss)
  })

  it('does not cache LandRecords errors or empty parcel details', async () => {
    upstreamOverrides.landRecordsStatus = 500
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: { lat: '32.54', lng: '-97.32', lrid: SAMPLE_LRID },
    }

    const failed = mockRes()
    await parcelHandler(req, failed)
    expect(failed.body?.properties ?? null).toBeNull()
    const callsAfterError = upstreamCalls.landRecords
    expect(callsAfterError).toBeGreaterThan(0)

    upstreamOverrides.landRecordsStatus = 200
    const retry = mockRes()
    await parcelHandler(req, retry)
    expect(retry.body.properties.lrid).toBe(SAMPLE_LRID)
    expect(upstreamCalls.landRecords).toBeGreaterThan(callsAfterError)
  })

  it('does not cache upstream 429 responses', async () => {
    upstreamOverrides.landRecordsStatus = 429
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: { lat: '32.54', lng: '-97.32', lrid: SAMPLE_LRID },
    }
    const first = mockRes()
    await parcelHandler(req, first)
    const calls = upstreamCalls.landRecords
    const second = mockRes()
    await parcelHandler(req, second)
    expect(upstreamCalls.landRecords).toBeGreaterThan(calls)
  })

  it('blocks unauthorized users from cached owner data', async () => {
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: { lat: '32.54', lng: '-97.32', lrid: SAMPLE_LRID },
    }
    const primed = mockRes()
    await parcelHandler(req, primed)
    expect(primed.body.properties.ownername).toBe('JANE DOE')

    anonymous()
    const denied = mockRes()
    await parcelHandler({ ...req, headers: {} }, denied)
    expect(denied.statusCode).toBe(401)
    expect(denied.body?.properties).toBeUndefined()
    expect(JSON.stringify(denied.body || {})).not.toMatch(/JANE DOE/)
  })

  it('bypasses the cache when the kill switch is off', async () => {
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: { lat: '32.54', lng: '-97.32', lrid: SAMPLE_LRID },
    }
    await parcelHandler(req, mockRes())
    const callsAfterWarm = upstreamCalls.landRecords

    process.env.PARCEL_CACHE_ENABLED = '0'
    const bypass = mockRes()
    await parcelHandler(req, bypass)
    expect(bypass.headers['X-Parcel-Cache']).toBe('bypass')
    expect(upstreamCalls.landRecords).toBeGreaterThan(callsAfterWarm)
  })

  it('caches bbox occupancy and skips the upstream call on hit', async () => {
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: {
        west: '-97.321',
        south: '32.539',
        east: '-97.319',
        north: '32.542',
        z: '17',
      },
    }
    const miss = mockRes()
    await parcelBboxHandler(req, miss)
    expect(miss.statusCode).toBe(200)
    expect(miss.body.occupancy[SAMPLE_LRID].owneraddr).toBe('123 MAIN ST')
    const callsAfterMiss = upstreamCalls.landRecords
    expect(callsAfterMiss).toBeGreaterThan(0)

    const hit = mockRes()
    await parcelBboxHandler(req, hit)
    expect(hit.headers['X-Parcel-Cache']).toBe('hit')
    expect(upstreamCalls.landRecords).toBe(callsAfterMiss)
  })

  it('counts only occupancy cache misses against the daily cap', async () => {
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: { lrid: SAMPLE_LRID },
    }

    const miss = mockRes()
    await parcelBboxHandler(req, miss)
    expect(miss.statusCode).toBe(200)
    const callsAfterMiss = upstreamCalls.landRecords

    const hit = mockRes()
    await parcelBboxHandler(req, hit)
    expect(hit.statusCode).toBe(200)
    expect(hit.headers['X-Parcel-Cache']).toBe('hit')
    expect(upstreamCalls.landRecords).toBe(callsAfterMiss)

    for (let i = 1; i < OCCUPANCY_DAILY_CAP; i += 1) {
      await recordOccupancyMiss('user-1')
    }

    const cappedHit = mockRes()
    await parcelBboxHandler(req, cappedHit)
    expect(cappedHit.statusCode).toBe(200)
    expect(cappedHit.headers['X-Parcel-Cache']).toBe('hit')

    resetParcelCacheForTests()
    const cappedMiss = mockRes()
    await parcelBboxHandler(req, cappedMiss)
    expect(cappedMiss.statusCode).toBe(429)
    expect(cappedMiss.body.code).toBe('OCCUPANCY_DAILY_CAP')
    expect(upstreamCalls.landRecords).toBe(callsAfterMiss)
  })

  it('retries occupancy-by-lrid with GET when WFS POST returns 405', async () => {
    upstreamOverrides.landRecordsPostStatus = 405
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: { lrid: SAMPLE_LRID },
    }

    const res = mockRes()
    await parcelBboxHandler(req, res)
    expect(res.statusCode).toBe(200)
    expect(res.body.occupancy[SAMPLE_LRID].owneraddr).toBe('123 MAIN ST')
    expect(res.headers['X-Parcel-Wfs']).toBe('200')
    expect(upstreamCalls.landRecords).toBeGreaterThanOrEqual(2)
    expect(await readOccupancyMissCount('user-1')).toBe(1)

    const hit = mockRes()
    await parcelBboxHandler(req, hit)
    expect(hit.headers['X-Parcel-Cache']).toBe('hit')
    expect(hit.body.occupancy[SAMPLE_LRID].owneraddr).toBe('123 MAIN ST')
  })

  it('does not cache or count a failed occupancy-by-lrid upstream call', async () => {
    upstreamOverrides.landRecordsPostStatus = 405
    upstreamOverrides.landRecordsStatus = 405
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: { lrid: SAMPLE_LRID },
    }

    const failed = mockRes()
    await parcelBboxHandler(req, failed)
    expect(failed.statusCode).toBe(200)
    expect(failed.body.occupancy).toEqual({})
    expect(failed.headers['Cache-Control']).toBe('private, no-store')
    expect(await readOccupancyMissCount('user-1')).toBe(0)
    const callsAfterFail = upstreamCalls.landRecords
    expect(callsAfterFail).toBeGreaterThan(0)

    upstreamOverrides.landRecordsPostStatus = 200
    upstreamOverrides.landRecordsStatus = 200
    const retry = mockRes()
    await parcelBboxHandler(req, retry)
    expect(retry.body.occupancy[SAMPLE_LRID].owneraddr).toBe('123 MAIN ST')
    expect(retry.headers['X-Parcel-Cache']).toBe('miss')
    expect(upstreamCalls.landRecords).toBeGreaterThan(callsAfterFail)
    expect(await readOccupancyMissCount('user-1')).toBe(1)
  })

  it('blocks unauthorized users from cached occupancy', async () => {
    const req = {
      method: 'GET',
      headers: AUTH_REQ,
      query: { lrid: SAMPLE_LRID },
    }
    await parcelBboxHandler(req, mockRes())

    anonymous()
    const denied = mockRes()
    await parcelBboxHandler({ ...req, headers: {} }, denied)
    expect(denied.statusCode).toBe(401)
    expect(JSON.stringify(denied.body || {})).not.toMatch(/123 MAIN ST/)
  })
})
