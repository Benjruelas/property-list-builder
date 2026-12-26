import { describe, it, expect } from 'vitest'
import {
  parcelIdsMatch,
  pickParcelFeature,
  pickNearestParcelFeature,
  propertiesMatchRequestedLrid,
  isLandRecordsLrid,
  normalizeParcelLookupLrid,
  resolveFeatureLrid,
} from '../parcelLookup.js'

const house = {
  properties: { lrid: 'aaa-1', ownername: 'JANE DOE' },
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]]] },
}
const school = {
  properties: { lrid: 'bbb-2', ownername: 'CEDAR HILL I S D' },
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [0.05, 0], [0.05, 0.05], [0, 0.05], [0, 0]]] },
}
const nearHouse = {
  properties: { lrid: 'ccc-3', ownername: 'NEAR LOT' },
  geometry: {
    type: 'Polygon',
    coordinates: [[[0.002, 0.002], [0.003, 0.002], [0.003, 0.003], [0.002, 0.003], [0.002, 0.002]]],
  },
}

describe('pickParcelFeature', () => {
  it('refuses overlapping WMS hits that do not match the clicked tile lrid', () => {
    expect(pickParcelFeature([school, house], 'aaa-1')?.properties.ownername).toBe('JANE DOE')
    expect(pickParcelFeature([school, house], 'missing-id')).toBeNull()
  })

  it('picks the smallest parcel when no lrid is known', () => {
    expect(pickParcelFeature([school, house])?.properties.lrid).toBe('aaa-1')
  })
})

describe('pickNearestParcelFeature', () => {
  it('picks the nearest lot when the query point is in a street gap', () => {
    expect(
      pickNearestParcelFeature([school, house, nearHouse], { lat: 0.0025, lng: 0.0025 })
        ?.properties.ownername,
    ).toBe('NEAR LOT')
  })

  it('still enforces lrid when provided', () => {
    expect(
      pickNearestParcelFeature([school, house, nearHouse], {
        lat: 0.0025,
        lng: 0.0025,
        lrid: 'aaa-1',
      })?.properties.ownername,
    ).toBe('JANE DOE')
    expect(
      pickNearestParcelFeature([school, house], {
        lat: 0.0025,
        lng: 0.0025,
        lrid: 'missing',
      }),
    ).toBeNull()
  })
})

describe('propertiesMatchRequestedLrid', () => {
  it('matches case-insensitively and rejects a different record', () => {
    expect(parcelIdsMatch('AAA-1', 'aaa-1')).toBe(true)
    expect(propertiesMatchRequestedLrid({ lrid: 'aaa-1' }, 'AAA-1')).toBe(true)
    expect(propertiesMatchRequestedLrid({ lrid: 'bbb-2' }, 'aaa-1')).toBe(false)
    expect(propertiesMatchRequestedLrid(null, 'aaa-1')).toBe(false)
    expect(propertiesMatchRequestedLrid({ lrid: 'aaa-1' }, '')).toBe(true)
  })
})

describe('normalizeParcelLookupLrid', () => {
  it('accepts UUID lrids and rejects tax parcelids', () => {
    const uuid = '35ee6823-1ee9-84e6-a2e5-28245736a41d'
    expect(isLandRecordsLrid(uuid)).toBe(true)
    expect(normalizeParcelLookupLrid(uuid)).toBe(uuid)
    expect(isLandRecordsLrid('00000119914000000')).toBe(false)
    expect(normalizeParcelLookupLrid('00000119914000000')).toBe('')
    expect(normalizeParcelLookupLrid('')).toBe('')
  })
})

describe('resolveFeatureLrid', () => {
  it('falls back to promoteId feature.id when properties.lrid is missing', () => {
    const uuid = '35ee6823-1ee9-84e6-a2e5-28245736a41d'
    expect(resolveFeatureLrid({ properties: { parceladdr: '1 MAIN' }, id: uuid })).toBe(uuid)
    expect(resolveFeatureLrid({ properties: { lrid: uuid }, id: 'other' })).toBe(uuid)
    expect(resolveFeatureLrid({ properties: { parcelid: '00000119914000000' }, id: 12 })).toBe('')
  })
})
