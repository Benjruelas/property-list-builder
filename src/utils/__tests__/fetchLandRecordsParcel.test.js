import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchLandRecordsParcel,
  resetParcelLookupDedupe,
} from '../fetchLandRecordsParcel'
import { tileNeedsAssessorEnrichment } from '../parcelPropertyMap'

const LRID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

describe('fetchLandRecordsParcel', () => {
  beforeEach(() => {
    resetParcelLookupDedupe()
    vi.stubGlobal('fetch', vi.fn())
  })

  it('dedupes an in-flight lookup for the same lrid', async () => {
    let release
    fetch.mockImplementation(() => new Promise((resolve) => {
      release = resolve
    }))
    const first = fetchLandRecordsParcel({ lat: 32.7, lng: -96.8, lrid: LRID })
    const second = fetchLandRecordsParcel({ lat: 32.71, lng: -96.81, lrid: LRID })
    release({
      ok: true,
      status: 200,
      json: async () => ({ properties: { lrid: LRID, ownername: 'Ada' }, source: 'wfs' }),
    })
    const [a, b] = await Promise.all([first, second])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(a.properties.OWNER_NAME).toBe('Ada')
    expect(b).toBe(a)
  })

  it('returns a calm details-unavailable result and does not throw', async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        code: 'parcel_budget',
        meter: 'details',
        error: 'More details are unavailable right now.',
        retryAfter: 120,
      }),
    })
    const result = await fetchLandRecordsParcel({ lat: 32.7, lng: -96.8, lrid: LRID })
    expect(result.detailsUnavailable).toBe(true)
    expect(result.message).toBe('More details are unavailable right now.')
  })

  it('does not need a lookup when the tile already has owner and address', () => {
    expect(tileNeedsAssessorEnrichment({
      OWNER_NAME: 'Ada Lovelace',
      SITUS_ADDR: '1 Main St',
    })).toBe(false)
    expect(tileNeedsAssessorEnrichment({
      SITUS_ADDR: '1 Main St',
      MKT_VAL: 10,
    })).toBe(true)
  })
})
