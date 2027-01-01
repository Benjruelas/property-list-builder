import { describe, expect, it } from 'vitest'
import {
  PARCEL_BBOX_TTL_SEC,
  PARCEL_DETAIL_TTL_SEC,
  PARCEL_OCCUPANCY_TTL_SEC,
  isCompleteOccupancyMap,
  isCompleteParcelDetail,
  parcelBboxCacheKey,
  parcelDetailCacheKey,
} from '../parcelCache.js'

describe('parcel cache policy', () => {
  it('uses 60-day detail and 30-day occupancy/bbox TTLs', () => {
    expect(PARCEL_DETAIL_TTL_SEC).toBe(60 * 24 * 60 * 60)
    expect(PARCEL_OCCUPANCY_TTL_SEC).toBe(30 * 24 * 60 * 60)
    expect(PARCEL_BBOX_TTL_SEC).toBe(30 * 24 * 60 * 60)
  })

  it('normalizes parcel ids and bbox keys with zoom', () => {
    expect(parcelDetailCacheKey({ lrid: ' ABC-1 ' })).toBe('parcel-cache:v1:detail:id:abc-1')
    expect(parcelBboxCacheKey({
      west: -97.32111,
      south: 32.53911,
      east: -97.31911,
      north: 32.54111,
      z: 17.2,
    })).toBe('parcel-cache:v1:bbox:17:-97.3211:32.5391:-97.3191:32.5411')
  })

  it('rejects empty or partial cache payloads', () => {
    expect(isCompleteParcelDetail({ properties: null })).toBe(false)
    expect(isCompleteParcelDetail({ properties: { lrid: 'x' } })).toBe(false)
    expect(isCompleteOccupancyMap({})).toBe(false)
    expect(isCompleteOccupancyMap({ a: { owneraddr: '', homestead_exemption: '' } })).toBe(false)
  })
})
