import { describe, it, expect } from 'vitest'
import {
  pickParcelHit,
  alternateLridForHit,
  legacyLridsCoveredByCurrent,
  preferFresherAssessor,
  isSameFootprint,
  summarizeParcelFeature,
} from '../parcelHit'

function square(layer, lrid, x, y, size, owner) {
  const ring = [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
    [x, y],
  ]
  return {
    sourceLayer: layer,
    properties: { lrid, ownername: owner },
    geometry: { type: 'Polygon', coordinates: [ring] },
  }
}

describe('isSameFootprint', () => {
  it('matches the same lrid and two outlines of one lot', () => {
    const a = summarizeParcelFeature(square('parcels', 'same', -96.96, 32.588, 0.0004, 'A'))
    const b = summarizeParcelFeature(square('parcel_us', 'same', -96.96, 32.588, 0.0004, 'B'))
    const shifted = summarizeParcelFeature(square('parcel_us', 'old', -96.96005, 32.58805, 0.00041, 'OLD'))
    const school = summarizeParcelFeature(square('parcel_us', 'school', -97.0, 32.5, 0.02, 'ISD'))
    expect(isSameFootprint(a, b)).toBe(true)
    expect(isSameFootprint(a, shifted)).toBe(true)
    expect(isSameFootprint(a, school)).toBe(false)
  })
})

describe('pickParcelHit', () => {
  it('drops the legacy twin and keeps the current layer', () => {
    const current = square('parcels', 'new-lot', -96.96, 32.588, 0.0004, 'CURRENT OWNER')
    const legacy = square('parcel_us', 'old-lot', -96.96002, 32.58802, 0.00039, 'PRIOR OWNER')
    expect(pickParcelHit([legacy, current])).toBe(current)
    expect(alternateLridForHit([legacy, current], current)).toBe('old-lot')
  })

  it('keeps the house when a much larger polygon also covers the tap', () => {
    const house = square('parcel_us', 'house', -96.96, 32.588, 0.0004, 'OWNER')
    const city = square('parcels', 'city', -97.05, 32.5, 0.05, 'CITY')
    expect(pickParcelHit([city, house])).toBe(house)
  })

  it('returns the only feature', () => {
    const only = square('parcel_us', 'solo', -96.96, 32.588, 0.0004, 'OWNER')
    expect(pickParcelHit([only])).toBe(only)
    expect(alternateLridForHit([only], only)).toBe('')
  })
})

describe('legacyLridsCoveredByCurrent', () => {
  it('hides the legacy outline when the current layer already draws that lot', () => {
    const current = square('parcels', 'new-lot', -96.96, 32.588, 0.0004, 'CURRENT')
    const legacy = square('parcel_us', 'old-lot', -96.96002, 32.58802, 0.00039, 'PRIOR')
    const other = square('parcel_us', 'neighbor', -96.95, 32.59, 0.0004, 'NEIGHBOR')
    expect(legacyLridsCoveredByCurrent([current, legacy, other])).toEqual(['old-lot'])
  })
})

describe('preferFresherAssessor', () => {
  it('uses the stacked record with the later sale, even if the old row was refreshed', () => {
    const staleRefresh = { properties: { OWNER_NAME: 'PRIOR OWNER', LAST_UPDATED: '2026-11-01', SALE_DATE: '2018-06-01' } }
    const current = { properties: { OWNER_NAME: 'CURRENT OWNER', LAST_UPDATED: '2021-05-01', SALE_DATE: '2021-04-01' } }
    expect(preferFresherAssessor(staleRefresh, current).properties.OWNER_NAME).toBe('CURRENT OWNER')
    expect(preferFresherAssessor(current, staleRefresh).properties.OWNER_NAME).toBe('CURRENT OWNER')
  })

  it('breaks a sale-date tie with the later assessor update', () => {
    const older = { properties: { OWNER_NAME: 'PRIOR OWNER', LAST_UPDATED: '2019-01-01', SALE_DATE: '2018-06-01' } }
    const newer = { properties: { OWNER_NAME: 'CURRENT OWNER', LAST_UPDATED: '2025-11-01', SALE_DATE: '2018-06-01' } }
    expect(preferFresherAssessor(older, newer).properties.OWNER_NAME).toBe('CURRENT OWNER')
  })

  it('keeps the chosen hit when the other row is not newer', () => {
    const chosen = { properties: { OWNER_NAME: 'CURRENT OWNER', LAST_UPDATED: '2025-01-01' } }
    const other = { properties: { OWNER_NAME: 'PRIOR OWNER' } }
    expect(preferFresherAssessor(chosen, other)).toBe(chosen)
    expect(preferFresherAssessor(chosen, null)).toBe(chosen)
    expect(preferFresherAssessor(null, other)).toBeNull()
  })
})
