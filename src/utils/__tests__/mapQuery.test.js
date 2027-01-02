import { describe, expect, it, vi } from 'vitest'
import { existingMapLayers, queryRenderedFeaturesSafe } from '../mapQuery'

describe('queryRenderedFeaturesSafe', () => {
  it('skips missing layers instead of querying them', () => {
    const map = {
      style: {},
      getLayer: vi.fn((id) => (id === 'leads-map-core' ? { id } : undefined)),
      queryRenderedFeatures: vi.fn(() => [{ properties: { leadId: 'lead_1' } }]),
    }

    expect(existingMapLayers(map, ['leads-map-glow', 'leads-map-core'])).toEqual(['leads-map-core'])
    const hits = queryRenderedFeaturesSafe(map, { x: 1, y: 2 }, {
      layers: ['leads-map-glow', 'leads-map-core', 'leads-map-icon'],
    })
    expect(hits).toHaveLength(1)
    expect(map.queryRenderedFeatures).toHaveBeenCalledWith(
      { x: 1, y: 2 },
      { layers: ['leads-map-core'] },
    )
  })

  it('returns no features when every requested layer is missing', () => {
    const map = {
      style: {},
      getLayer: vi.fn(() => undefined),
      queryRenderedFeatures: vi.fn(() => {
        throw new Error("The layer 'leads-map-glow' does not exist in the map's style and cannot be queried for features.")
      }),
    }
    expect(queryRenderedFeaturesSafe(map, { x: 0, y: 0 }, { layers: ['leads-map-glow'] })).toEqual([])
    expect(map.queryRenderedFeatures).not.toHaveBeenCalled()
  })
})
