import { describe, expect, it } from 'vitest'
import {
  OCCUPANCY_MIN_ZOOM,
  shouldFetchOccupancy,
  tileBounds,
  tileQueryValue,
  tileXY,
  tilesCoveringBbox,
} from '../../../shared/parcelGrid.js'

describe('parcel occupancy grid', () => {
  it('snaps nearby viewports onto the same z16 tile', () => {
    const dallas = tileXY(-96.797, 32.7767, 16)
    const nearby = tileXY(-96.7974, 32.7769, 16)
    expect(nearby).toEqual(dallas)
    const bounds = tileBounds(dallas.z, dallas.x, dallas.y)
    expect(bounds.west).toBeLessThan(-96.797)
    expect(bounds.east).toBeGreaterThan(-96.797)
    expect(bounds.south).toBeLessThan(32.7767)
    expect(bounds.north).toBeGreaterThan(32.7767)
  })

  it('uses one shared key for pans that stay inside the same chunks', () => {
    const first = tilesCoveringBbox({
      west: -96.800,
      south: 32.770,
      east: -96.798,
      north: 32.772,
    })
    const second = tilesCoveringBbox({
      west: -96.7995,
      south: 32.7704,
      east: -96.7982,
      north: 32.7718,
    })
    expect(first?.length).toBeGreaterThan(0)
    expect(tileQueryValue(first)).toBe(tileQueryValue(second))
  })

  it('does not request a viewport wider than four chunks', () => {
    expect(tilesCoveringBbox({
      west: -97.2,
      south: 32.4,
      east: -96.4,
      north: 33.0,
    })).toBeNull()
  })

  it('skips occupancy below the label zoom and repeats of the same chunks', () => {
    const tiles = tilesCoveringBbox({
      west: -96.800,
      south: 32.770,
      east: -96.798,
      north: 32.772,
    })
    expect(shouldFetchOccupancy({ zoom: OCCUPANCY_MIN_ZOOM - 1, tiles, previousKey: '' }).fetch).toBe(false)
    const key = tileQueryValue(tiles)
    expect(shouldFetchOccupancy({ zoom: 18, tiles, previousKey: key }).fetch).toBe(false)
    expect(shouldFetchOccupancy({ zoom: 18, tiles, previousKey: '' })).toEqual({ fetch: true, key })
  })
})
