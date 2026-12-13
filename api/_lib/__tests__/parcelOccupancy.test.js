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

import occupancyHandler, { redactProviderSnippet } from '../../parcel-occupancy.js'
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
import { OCCUPANCY_STALE_NOTE, OCCUPANCY_UNKNOWN_NOTE, ownerNamesMatch } from '../occupancyFields.js'

const LRID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

function lridFor(n) {
  return `aaaaaaaa-bbbb-4ccc-8ddd-${n.toString(16).padStart(12, '0')}`
}

/** GeoJSON FeatureCollection, the shape /api/parcel reads from WFS. */
function wfsFeature(properties) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        id: properties.lrid,
        geometry: null,
        properties,
      }],
    }),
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

  it('parses the WFS GeoJSON the details path uses and makes one provider call', async () => {
    landRecordsFetch.mockResolvedValueOnce(wfsFeature({
      lrid: LRID,
      parceladdr: '123 Main St',
      owneraddr: '123 Main Street',
      ownername: 'Ada Lovelace',
      ownertype: 'INDIVIDUAL',
    }))
    const occupied = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.10'), occupied)
    expect(occupied.statusCode).toBe(200)
    expect(occupied.body.ownerOccupied).toBe('Yes')
    expect(occupied.body.cached).toBe(false)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    const [url, init] = landRecordsFetch.mock.calls[0]
    const parsed = new URL(url)
    expect(parsed.origin + parsed.pathname).toBe('https://api.landrecords.us/pro/wms')
    expect(parsed.searchParams.get('request')).toBe('GetFeatureInfo')
    expect(parsed.searchParams.get('info_format')).toBe('application/json')
    expect(parsed.searchParams.get('layers')).toBe('pro:parcel_us')
    expect(parsed.searchParams.get('resourceId')).toBeNull()
    expect(parsed.searchParams.get('cql_filter')).toBeNull()
    expect(parsed.search).not.toContain('ValueReference')
    expect(parsed.search).not.toContain('outFields')
    expect(init.method).toBeUndefined()
    expect(init.body).toBeUndefined()
    expect(init.contentType).toBeUndefined()
    expect(init.accept).toBeUndefined()
    expect(url).not.toContain('FeatureServer')
    expect(url).not.toContain('parcel-bbox')
    expect(url).not.toContain('/pro/wfs')
    expect(writeParcelLookupCache).toHaveBeenCalledWith(expect.objectContaining({
      lrid: LRID,
      scope: 'occupancy',
      source: 'occupancy',
      properties: expect.objectContaining({
        SITUS_ADDR: '123 Main St',
        MAIL_ADDR: '123 Main Street',
        OWNER_NAME: 'Ada Lovelace',
      }),
    }))

    landRecordsFetch.mockResolvedValueOnce(wfsFeature({
      lrid: lridFor(9),
      parceladdr: '123 Main St',
      owneraddr: 'PO Box 9',
      ownername: 'Ada Lovelace',
      ownertype: 'INDIVIDUAL',
    }))
    const absentee = mockRes()
    await occupancyHandler(occReq({ lrid: lridFor(9), lat: '32.77', lng: '-96.8' }, '203.0.113.12'), absentee)
    expect(absentee.body.ownerOccupied).toBe('No')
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
    landRecordsFetch.mockResolvedValue(wfsFeature({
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
    landRecordsFetch.mockImplementation(async () => wfsFeature({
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
    landRecordsFetch.mockResolvedValueOnce(wfsFeature({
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

  it('uses one GetFeatureInfo when resourceId of the tile lrid is an empty collection', async () => {
    const tileLrid = 'dae996d1-9fb2-49f3-3998-b9fc486291e0'
    const providerLrid = '11111111-2222-4333-8444-555555555555'
    landRecordsFetch.mockImplementation(async (url) => {
      const href = String(url)
      if (href.includes('resourceId') || href.includes('/pro/wfs')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({
            type: 'FeatureCollection',
            numberMatched: 0,
            numberReturned: 0,
            features: [],
          }),
        }
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({
          type: 'FeatureCollection',
          numberMatched: 1,
          numberReturned: 1,
          features: [{
            type: 'Feature',
            id: providerLrid,
            properties: {
              lrid: providerLrid,
              parceladdr: '912 LINDEN DR',
              owneraddr: '912 LINDEN DR',
              ownername: 'RUELAS SHERILYN',
              ownertype: 'INDIVIDUAL',
            },
          }],
        }),
      }
    })
    const occupied = mockRes()
    await occupancyHandler(occReq({ lrid: tileLrid, lat: '32.77', lng: '-96.8' }, '203.0.113.94'), occupied)
    expect(occupied.statusCode).toBe(200)
    expect(occupied.body.ownerOccupied).toBe('Yes')
    expect(occupied.body.cached).toBe(false)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    const href = String(landRecordsFetch.mock.calls[0][0])
    expect(href).toContain('/pro/wms')
    expect(href).toContain('GetFeatureInfo')
    expect(href).not.toContain('resourceId')
    expect(writeParcelLookupCache).toHaveBeenCalledWith(expect.objectContaining({
      lrid: tileLrid,
      properties: expect.objectContaining({
        SITUS_ADDR: '912 LINDEN DR',
        MAIL_ADDR: '912 LINDEN DR',
        OWNER_NAME: 'RUELAS SHERILYN',
      }),
    }))
  })

  it('parses the FeatureCollection /api/parcel accepts from the point lookup', async () => {
    const body = {
      type: 'FeatureCollection',
      numberMatched: 1,
      numberReturned: 1,
      features: [{
        type: 'Feature',
        id: LRID,
        geometry: null,
        properties: {
          lrid: LRID,
          parceladdr: '912 Linden Dr',
          owneraddr: '912 Linden Dr',
          ownername: 'Ada Lovelace',
          ownertype: 'INDIVIDUAL',
        },
      }],
    }
    const providerResponse = () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/geo+json' },
      text: async () => JSON.stringify(body),
    })
    landRecordsFetch.mockResolvedValueOnce(providerResponse())
    const occupied = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.94'), occupied)
    expect(occupied.statusCode).toBe(200)
    expect(occupied.body.ownerOccupied).toBe('Yes')
    expect(occupied.body.cached).toBe(false)
    expect(writeParcelLookupCache).toHaveBeenCalledWith(expect.objectContaining({
      properties: expect.objectContaining({
        SITUS_ADDR: '912 Linden Dr',
        OWNER_NAME: 'Ada Lovelace',
      }),
    }))

    landRecordsFetch.mockResolvedValueOnce(providerResponse())
    const details = mockRes()
    await parcelHandler({
      method: 'GET',
      headers: { 'x-forwarded-for': '203.0.113.94' },
      query: { lat: '32.77', lng: '-96.8', lrid: LRID },
      socket: {},
    }, details)
    expect(details.statusCode).toBe(200)
    expect(details.body.source).toBe('wms')
    expect(details.body.properties).toMatchObject({
      lrid: LRID,
      parceladdr: '912 Linden Dr',
      ownername: 'Ada Lovelace',
    })
    expect(landRecordsFetch).toHaveBeenCalledTimes(2)
  })

  it('logs a redacted line when the provider returns an ExceptionReport', async () => {
    const secret = 'super-secret-landrecords-key'
    vi.stubEnv('LANDRECORDS_API_KEY', secret)
    landRecordsFetch.mockResolvedValue({
      ok: false,
      status: 400,
      headers: { get: () => 'text/xml; charset=utf-8' },
      text: async () => `<?xml version="1.0"?><ows:ExceptionReport xmlns:ows="http://www.opengis.net/ows/1.1"><ows:Exception exceptionCode="InvalidParameterValue"><ows:ExceptionText>Could not compile filter token=${secret}</ows:ExceptionText></ows:Exception></ows:ExceptionReport>`,
    })
    const res = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.95'), res)
    expect(res.statusCode).toBe(502)
    expect(res.body).toEqual({ error: 'Occupancy lookup failed' })
    expect(writeParcelLookupCache).not.toHaveBeenCalled()
    const logged = console.error.mock.calls.map((args) => args.join(' ')).join('\n')
    expect(logged).toContain('[parcel-occupancy] provider failure status=400')
    expect(logged).toContain('content-type=text/xml; charset=utf-8')
    expect(logged).toContain('Could not compile filter')
    expect(logged).not.toContain(secret)
    expect(redactProviderSnippet(`token=${secret} Bearer ${secret}`, secret)).not.toContain(secret)
  })

  it('logs a quota 429 and does not call the provider again after the month latches', async () => {
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '50')
    landRecordsFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({
        error: 'This key is over its monthly PARCEL_DETAILS limit.',
        meter: 'PARCEL_DETAILS',
      }),
    })
    const first = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.96'), first)
    expect(first.statusCode).toBe(503)
    expect(first.body.meter).toBe('details')
    const logged = console.error.mock.calls.map((args) => args.join(' ')).join('\n')
    expect(logged).toContain('status=429')
    expect(logged).toContain('content-type=application/json')
    expect(logged).toContain('PARCEL_DETAILS')

    const second = mockRes()
    await occupancyHandler(occReq({ lrid: lridFor(4), lat: '32.78', lng: '-96.81' }, '203.0.113.96'), second)
    expect(second.statusCode).toBe(503)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
  })

  it('does not cache an empty provider response', async () => {
    landRecordsFetch.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ type: 'FeatureCollection', features: [] }),
    })
    const res = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.91'), res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toMatchObject({
      ownerOccupied: null,
      limitReached: false,
      cached: false,
      note: OCCUPANCY_UNKNOWN_NOTE,
    })
    expect(writeParcelLookupCache).not.toHaveBeenCalled()
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    const logged = console.error.mock.calls.map((args) => args.join(' ')).join('\n')
    expect(logged).toContain('featureCount=0')
    expect(logged).toContain('keys=type,features')
    expect(logged).not.toMatch(/Bearer|test-key|owneraddr|ownername/i)
  })

  it('does not cache a feature that has no properties', async () => {
    landRecordsFetch.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        features: [{ attributes: { lrid: LRID } }],
      }),
    })
    const res = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.92'), res)
    expect(res.body.ownerOccupied).toBeNull()
    expect(res.body.note).toBe(OCCUPANCY_UNKNOWN_NOTE)
    expect(writeParcelLookupCache).not.toHaveBeenCalled()
    const logged = console.error.mock.calls.map((args) => args.join(' ')).join('\n')
    expect(logged).toContain('featureCount=1')
  })

  it('treats a PROP_ID-only cached record as a miss', async () => {
    readParcelLookupCache.mockResolvedValue({
      scope: 'occupancy',
      properties: {
        PROP_ID: LRID,
        SITUS_ADDR: '',
        OWNER_NAME: '',
        MAIL_ADDR: '',
        OWNER_TYPE: '',
      },
    })
    landRecordsFetch.mockResolvedValue(wfsFeature({
      lrid: LRID,
      parceladdr: '912 Linden Dr',
      owneraddr: 'PO Box 4',
      ownername: 'Ada Lovelace',
      ownertype: 'INDIVIDUAL',
    }))
    const res = mockRes()
    await occupancyHandler(occReq({ lrid: LRID, lat: '32.77', lng: '-96.8' }, '203.0.113.93'), res)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    expect(res.body.cached).toBe(false)
    expect(res.body.ownerOccupied).toBe('No')
    expect(writeParcelLookupCache).toHaveBeenCalledWith(expect.objectContaining({
      properties: expect.objectContaining({ SITUS_ADDR: '912 Linden Dr' }),
    }))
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

  it('does not cache a provider owner that does not match the tile', async () => {
    vi.stubEnv('OCCUPANCY_DAILY_LIMIT', '1')
    const tileLrid = 'dae996d1-9fb2-49f3-3998-b9fc486291e0'
    landRecordsFetch.mockResolvedValue(wfsFeature({
      lrid: tileLrid,
      parceladdr: '912 LINDEN DR BURLESON 76028',
      owneraddr: '912 LINDEN DR BURLESON 76028',
      ownername: 'DAVIS MARK ANTHONY',
      ownertype: 'INDIVIDUAL',
      totalvalue: 350305,
      saledate: '2024-05-09',
    }))
    const res = mockRes()
    await occupancyHandler(occReq({
      lrid: tileLrid,
      lat: '32.54212',
      lng: '-97.32011',
      owner: 'RUELAS SHERILYN',
    }, '203.0.113.70'), res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toMatchObject({
      ownerOccupied: null,
      limitReached: false,
      cached: false,
      stale: true,
      note: OCCUPANCY_STALE_NOTE,
    })
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    const href = String(landRecordsFetch.mock.calls[0][0])
    expect(href).toContain('/pro/wms')
    expect(href).toContain('request=GetFeatureInfo')
    expect(href).toContain('layers=pro%3Aparcel_us')
    expect(href).not.toContain('resourceId')
    expect(writeParcelLookupCache).not.toHaveBeenCalled()
    const logged = console.error.mock.calls.map((args) => args.join(' ')).join('\n')
    expect(logged).toContain('provider owner does not match the tile owner; not cached')
    expect(logged).not.toContain('DAVIS')
    expect(logged).not.toContain('RUELAS')

    const second = mockRes()
    await occupancyHandler(occReq({
      lrid: lridFor(8),
      lat: '32.78',
      lng: '-96.81',
      owner: 'RUELAS SHERILYN',
    }, '203.0.113.70'), second)
    expect(second.body.limitReached).toBe(true)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
  })

  it('does not serve a cached previous owner when the tile owner differs', async () => {
    readParcelLookupCache.mockResolvedValue({
      scope: 'occupancy',
      properties: {
        SITUS_ADDR: '912 LINDEN DR BURLESON 76028',
        MAIL_ADDR: '912 LINDEN DR BURLESON 76028',
        OWNER_NAME: 'DAVIS MARK ANTHONY',
        MKT_VAL: 350305,
        SALE_DATE: '2024-05-09',
      },
    })
    const res = mockRes()
    await occupancyHandler(occReq({
      lrid: 'dae996d1-9fb2-49f3-3998-b9fc486291e0',
      lat: '32.54212',
      lng: '-97.32011',
      owner: 'RUELAS SHERILYN',
    }), res)
    expect(landRecordsFetch).not.toHaveBeenCalled()
    expect(writeParcelLookupCache).not.toHaveBeenCalled()
    expect(res.body).toMatchObject({
      ownerOccupied: null,
      stale: true,
      cached: true,
      note: OCCUPANCY_STALE_NOTE,
    })
  })

  it('does not treat a partial details cache as an occupancy answer', async () => {
    readParcelLookupCache.mockResolvedValue({
      scope: 'partial',
      providerStale: true,
      properties: {
        SITUS_ADDR: '912 LINDEN DR',
        OWNER_NAME: 'RUELAS SHERILYN',
        YEAR_BUILT: '1974',
      },
    })
    landRecordsFetch.mockResolvedValue(wfsFeature({
      lrid: LRID,
      parceladdr: '912 LINDEN DR',
      owneraddr: 'PO BOX 9',
      ownername: 'RUELAS SHERILYN',
      ownertype: 'INDIVIDUAL',
    }))
    const res = mockRes()
    await occupancyHandler(occReq({
      lrid: LRID,
      lat: '32.77',
      lng: '-96.8',
      owner: 'RUELAS SHERILYN',
    }, '203.0.113.77'), res)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    expect(res.body.ownerOccupied).toBe('No')
    expect(res.body.cached).toBe(false)
  })

  it('caches occupancy when the provider owner matches the tile owner', async () => {
    landRecordsFetch.mockResolvedValue(wfsFeature({
      lrid: LRID,
      parceladdr: '912 LINDEN DR',
      owneraddr: 'PO BOX 9',
      ownername: 'RUELAS, SHERILYN',
      ownertype: 'INDIVIDUAL',
    }))
    const res = mockRes()
    await occupancyHandler(occReq({
      lrid: LRID,
      lat: '32.77',
      lng: '-96.8',
      owner: 'RUELAS SHERILYN',
    }, '203.0.113.71'), res)
    expect(res.body.ownerOccupied).toBe('No')
    expect(res.body.stale).toBeUndefined()
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    expect(writeParcelLookupCache).toHaveBeenCalledWith(expect.objectContaining({
      properties: expect.objectContaining({ OWNER_NAME: 'RUELAS, SHERILYN' }),
    }))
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

describe('ownerNamesMatch', () => {
  it('accepts the same person with punctuation or an extra initial', () => {
    expect(ownerNamesMatch('RUELAS SHERILYN', 'RUELAS, SHERILYN')).toBe(true)
    expect(ownerNamesMatch('RUELAS SHERILYN', 'RUELAS SHERILYN L')).toBe(true)
    expect(ownerNamesMatch('SMITH JOHN JR', 'SMITH JOHN')).toBe(true)
  })

  it('rejects the previous owner', () => {
    expect(ownerNamesMatch('RUELAS SHERILYN', 'DAVIS MARK ANTHONY')).toBe(false)
    expect(ownerNamesMatch('SMITH JOHN', 'SMITH JANE')).toBe(false)
    expect(ownerNamesMatch('RUELAS SHERILYN', '')).toBe(false)
  })
})
