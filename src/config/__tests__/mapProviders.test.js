import { describe, it, expect } from 'vitest'
import { parcelTileUrl } from '../mapProviders'

describe('parcelTileUrl', () => {
  it('busts caches after dropping the older z17 dataset', () => {
    expect(parcelTileUrl()).toBe('/api/tiles?z={z}&x={x}&y={y}&v=5')
  })
})
