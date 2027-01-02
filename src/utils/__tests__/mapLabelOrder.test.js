import { describe, expect, it } from 'vitest'
import { firstBasemapSymbolLayerId } from '../mapLabelOrder'

describe('firstBasemapSymbolLayerId', () => {
  it('returns the first basemap symbol layer so overlays can sit underneath labels', () => {
    const map = {
      getStyle: () => ({
        layers: [
          { id: 'background', type: 'background' },
          { id: 'parcels-line', type: 'line' },
          { id: 'basemap-place-label', type: 'symbol' },
          { id: 'basemap-poi-label', type: 'symbol' },
        ],
      }),
      getLayer: (id) => (id === 'basemap-place-label' ? { id } : undefined),
      style: {},
    }
    expect(firstBasemapSymbolLayerId(map)).toBe('basemap-place-label')
  })
})
