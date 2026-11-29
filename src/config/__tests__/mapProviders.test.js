import { describe, it, expect } from 'vitest'
import { parcelTileUrl } from '../mapProviders'

describe('parcelTileUrl', () => {
  it('requests the API tile host and busts tiles from before the outline fix', () => {
    expect(parcelTileUrl()).toBe('/api/tiles?z={z}&x={x}&y={y}&v=5')
  })
})
