import { describe, expect, it } from 'vitest'
import { selectPointFeature, wmsGetFeatureInfoUrl } from '../parcelPointLookup.js'

const TILE = 'dae996d1-9fb2-49f3-3998-b9fc486291e0'
const OTHER = '11111111-2222-4333-8444-555555555555'

describe('wmsGetFeatureInfoUrl', () => {
  it('matches the details point lookup and does not filter by id', () => {
    const url = new URL(wmsGetFeatureInfoUrl(32.77, -96.8))
    expect(url.origin + url.pathname).toBe('https://api.landrecords.us/pro/wms')
    expect(url.searchParams.get('request')).toBe('GetFeatureInfo')
    expect(url.searchParams.get('info_format')).toBe('application/json')
    expect(url.searchParams.get('layers')).toBe('pro:parcel_us')
    expect(url.searchParams.get('feature_count')).toBe('10')
    expect(url.searchParams.get('resourceId')).toBeNull()
    expect(url.searchParams.get('cql_filter')).toBeNull()
    expect(url.search).not.toContain('outFields')
  })
})

describe('selectPointFeature', () => {
  it('keeps the feature whose lrid matches the tile', () => {
    const match = { properties: { lrid: TILE, parceladdr: '912 LINDEN DR' }, geometry: null }
    const other = { properties: { lrid: OTHER, parceladdr: '1 MAIN' }, geometry: null }
    expect(selectPointFeature([other, match], TILE)).toBe(match)
  })

  it('uses the parcel under the point when the tile lrid is not a provider id', () => {
    const house = {
      properties: { lrid: OTHER, parceladdr: '912 LINDEN DR', ownername: 'RUELAS SHERILYN' },
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [0.0001, 0], [0.0001, 0.0001], [0, 0]]] },
    }
    const district = {
      properties: { lrid: '22222222-3333-4444-8555-666666666666', parceladdr: '' },
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
    }
    expect(selectPointFeature([district, house], TILE)).toBe(house)
  })
})
