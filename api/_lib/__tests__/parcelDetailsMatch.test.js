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

import parcelHandler from '../../parcel.js'
import { resetUpstreamBudgetState } from '../parcelUpstreamBudget.js'
import { ADDITIONAL_RECORDS_UNAVAILABLE } from '../../../src/utils/fetchLandRecordsParcel.js'

const TILE = 'dae996d1-9fb2-49f3-3998-b9fc486291e0'
const OLD = '18cdd2df-1111-4222-8333-444444444444'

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
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

function parcelReq(query) {
  return {
    method: 'GET',
    headers: { 'x-forwarded-for': '203.0.113.40' },
    query,
    socket: {},
  }
}

function feature(properties) {
  return {
    type: 'Feature',
    properties,
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [-97.321, 32.541],
        [-97.319, 32.541],
        [-97.319, 32.543],
        [-97.321, 32.543],
        [-97.321, 32.541],
      ]],
    },
  }
}

const tileQuery = {
  lat: '32.54212',
  lng: '-97.32011',
  lrid: TILE,
  address: '912 LINDEN DR',
  owner: 'RUELAS SHERILYN',
  value: '385000',
}

describe('parcel details across dataset vintages', () => {
  beforeEach(() => {
    resetUpstreamBudgetState()
    landRecordsFetch.mockReset()
    readParcelLookupCache.mockReset()
    readParcelLookupCache.mockResolvedValue(null)
    writeParcelLookupCache.mockReset()
    writeParcelLookupMiss.mockReset()
    vi.stubEnv('LANDRECORDS_API_KEY', 'test-key')
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '100000')
    vi.stubEnv('PARCEL_DETAILS_DAILY_CAP', '100000')
    vi.stubEnv('PARCEL_DETAILS_IP_DAILY_CAP', '100000')
    vi.stubEnv('PARCEL_QUERY_MONTHLY_CAP', '100000')
    vi.stubEnv('PARCEL_QUERY_DAILY_CAP', '100000')
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('accepts the same address when the provider lrid is the older extract', async () => {
    landRecordsFetch.mockResolvedValue(jsonResponse({
      features: [feature({
        lrid: OLD,
        parceladdr: '912 LINDEN DR BURLESON 76028',
        ownername: 'RUELAS SHERILYN',
        owneraddr: 'PO BOX 9',
        yearbuilt: 1998,
        bldgsqft: 1800,
        usedesc: 'Single Family',
        totalvalue: 385000,
      })],
    }))
    const res = mockRes()
    await parcelHandler(parcelReq(tileQuery), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.providerStale).toBe(false)
    expect(res.body.source).toBe('wms')
    expect(res.body.properties).toMatchObject({
      lrid: TILE,
      ownername: 'RUELAS SHERILYN',
      owneraddr: 'PO BOX 9',
      yearbuilt: 1998,
      bldgsqft: 1800,
      usedesc: 'Single Family',
      totalvalue: 385000,
    })
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    const href = String(landRecordsFetch.mock.calls[0][0])
    expect(href).toContain('/pro/wms')
    expect(href).toContain('GetFeatureInfo')
    expect(href).not.toContain('/pro/wfs')
    expect(JSON.stringify(landRecordsFetch.mock.calls[0])).not.toContain('PropertyIsEqualTo')
    expect(writeParcelLookupMiss).not.toHaveBeenCalled()
    expect(writeParcelLookupCache).toHaveBeenCalledWith(expect.objectContaining({
      lrid: TILE,
      providerStale: false,
    }))
  })

  it('drops the provider owner and mailing address when they are the previous owner', async () => {
    landRecordsFetch.mockResolvedValue(jsonResponse({
      features: [feature({
        lrid: OLD,
        parceladdr: '912 LINDEN DR BURLESON 76028',
        ownername: 'DAVIS MARK ANTHONY',
        OWNER_NAME: 'DAVIS MARK ANTHONY',
        ownerlist: ['MARK ANTHONY DAVIS'],
        owner2: 'DAVIS MARK',
        mail_name: 'MARK ANTHONY DAVIS',
        careof: 'DAVIS',
        owneraddr: '912 LINDEN DR BURLESON 76028',
        ownercity: 'BURLESON',
        ownerstate: 'TX',
        ownerzip: '76028',
        MAIL_ADDR: '912 LINDEN DR BURLESON 76028',
        ownertype: 'INDIVIDUAL',
        yearbuilt: 1974,
        bldgsqft: 1600,
        saledate: '2024-05-09',
        usedesc: 'Single Family',
        homestead_exemption: 'Yes',
        totalvalue: 350305,
      })],
    }))
    const res = mockRes()
    await parcelHandler(parcelReq(tileQuery), res)
    expect(res.body.providerStale).toBe(true)
    expect(res.body.properties.lrid).toBe(TILE)
    expect(res.body.properties.ownername).toBe('RUELAS SHERILYN')
    expect(res.body.properties.ownertype).toBe('INDIVIDUAL')
    expect(res.body.properties.owneraddr).toBeUndefined()
    expect(res.body.properties.ownercity).toBeUndefined()
    expect(res.body.properties.OWNER_NAME).toBeUndefined()
    expect(res.body.properties.ownerlist).toBeUndefined()
    expect(res.body.properties.owner2).toBeUndefined()
    expect(res.body.properties.mail_name).toBeUndefined()
    expect(res.body.properties.careof).toBeUndefined()
    expect(res.body.properties.MAIL_ADDR).toBeUndefined()
    expect(res.body.properties.yearbuilt).toBe(1974)
    expect(res.body.properties.bldgsqft).toBe(1600)
    expect(res.body.properties.saledate).toBe('2024-05-09')
    expect(res.body.properties.usedesc).toBe('Single Family')
    expect(res.body.properties.homestead_exemption).toBe('Yes')
    expect(res.body.properties.totalvalue).toBe(385000)
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    expect(writeParcelLookupMiss).not.toHaveBeenCalled()
    const cachedRow = writeParcelLookupCache.mock.calls[0][0]
    expect(cachedRow).toMatchObject({
      lrid: TILE,
      scope: 'partial',
      providerStale: true,
    })
    expect(cachedRow.properties.ownername).toBe('RUELAS SHERILYN')
    expect(cachedRow.properties.ownerlist).toBeUndefined()
    expect(cachedRow.properties.owner2).toBeUndefined()
    expect(cachedRow.properties.mail_name).toBeUndefined()
    expect(cachedRow.properties.careof).toBeUndefined()
    expect(cachedRow.properties.MAIL_ADDR).toBeUndefined()
    expect(cachedRow.properties.yearbuilt).toBe(1974)
    expect(JSON.stringify(cachedRow.properties)).not.toContain('DAVIS')
    expect(JSON.stringify(landRecordsFetch.mock.calls)).not.toContain('PropertyIsEqualTo')
    expect(JSON.stringify(landRecordsFetch.mock.calls)).not.toContain('/pro/wfs')
  })

  it('strips ownerlist from a cached stale partial record before returning it', async () => {
    readParcelLookupCache.mockResolvedValue({
      scope: 'partial',
      providerStale: true,
      source: 'wms',
      properties: {
        lrid: TILE,
        ownername: 'RUELAS SHERILYN',
        ownerlist: ['MARK ANTHONY DAVIS'],
        owner2: 'DAVIS MARK',
        mail_city: 'BURLESON',
        careof: 'DAVIS',
        ownertype: 'INDIVIDUAL',
        yearbuilt: 1974,
        bldgsqft: 1600,
      },
    })
    const res = mockRes()
    await parcelHandler(parcelReq(tileQuery), res)
    expect(landRecordsFetch).not.toHaveBeenCalled()
    expect(res.body.providerStale).toBe(true)
    expect(res.body.source).toBe('cache')
    expect(res.body.properties.ownername).toBe('RUELAS SHERILYN')
    expect(res.body.properties.ownertype).toBe('INDIVIDUAL')
    expect(res.body.properties.ownerlist).toBeUndefined()
    expect(res.body.properties.owner2).toBeUndefined()
    expect(res.body.properties.mail_city).toBeUndefined()
    expect(res.body.properties.careof).toBeUndefined()
    expect(res.body.properties.yearbuilt).toBe(1974)
    expect(JSON.stringify(res.body.properties)).not.toContain('DAVIS')
    const cachedRow = writeParcelLookupCache.mock.calls[0][0]
    expect(cachedRow).toMatchObject({
      lrid: TILE,
      scope: 'partial',
      providerStale: true,
      source: 'wms',
    })
    expect(cachedRow.properties.ownerlist).toBeUndefined()
    expect(cachedRow.properties.ownername).toBe('RUELAS SHERILYN')
    expect(cachedRow.properties.yearbuilt).toBe(1974)
    expect(JSON.stringify(cachedRow.properties)).not.toContain('DAVIS')
  })

  it('returns null and does not call WFS when nothing matches the tap', async () => {
    landRecordsFetch.mockResolvedValue(jsonResponse({
      features: [feature({
        lrid: OLD,
        parceladdr: '100 OAK ST',
        ownername: 'SOMEONE ELSE',
        yearbuilt: 1950,
      })],
    }))
    const res = mockRes()
    await parcelHandler(parcelReq({
      ...tileQuery,
      lat: '32.9',
      lng: '-96.9',
    }), res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ properties: null, source: 'none' })
    expect(ADDITIONAL_RECORDS_UNAVAILABLE).toBe('Additional records unavailable for this parcel')
    expect(landRecordsFetch).toHaveBeenCalledTimes(1)
    expect(String(landRecordsFetch.mock.calls[0][0])).toContain('GetFeatureInfo')
    expect(JSON.stringify(landRecordsFetch.mock.calls)).not.toContain('PropertyIsEqualTo')
    expect(JSON.stringify(landRecordsFetch.mock.calls)).not.toContain('/pro/wfs')
    expect(writeParcelLookupCache).not.toHaveBeenCalled()
    expect(writeParcelLookupMiss).toHaveBeenCalledWith(expect.objectContaining({ lrid: TILE }))
  })
})
