import { describe, expect, it } from 'vitest'
import { safeGetLayer } from '../mapLayer'

describe('safeGetLayer', () => {
  it('does not call getLayer when the style is gone', () => {
    let called = false
    const map = {
      style: null,
      getLayer() {
        called = true
        throw new TypeError("Cannot read properties of undefined (reading 'getLayer')")
      },
    }
    expect(safeGetLayer(map, 'basemap-layer')).toBeUndefined()
    expect(called).toBe(false)
    expect(safeGetLayer(undefined, 'basemap-layer')).toBeUndefined()
  })

  it('returns the layer when the style is mounted', () => {
    const layer = { id: 'parcels-fill' }
    const map = {
      style: {},
      getLayer(id) {
        return id === 'parcels-fill' ? layer : undefined
      },
    }
    expect(safeGetLayer(map, 'parcels-fill')).toBe(layer)
    expect(safeGetLayer(map, 'missing')).toBeUndefined()
  })
})
