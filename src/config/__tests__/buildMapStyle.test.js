import { describe, it, expect } from 'vitest'
import { buildMapStyle, buildEmptyMapStyle } from '../buildMapStyle'
import { getMapboxFallbackSource } from '../mapProviders'

describe('buildMapStyle', () => {
  it('builds a single raster basemap layer without terrain', () => {
    const source = {
      tileUrl: 'https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=test',
      tileSize: 512,
      maxzoom: 22,
      attribution: '&copy; Google',
      provider: 'google',
    }
    const style = buildMapStyle(source, 'satellite')
    expect(style.version).toBe(8)
    expect(style.sources.basemap.tiles[0]).toContain('tile.googleapis.com')
    expect(style.layers).toHaveLength(2)
    expect(style.layers[0].id).toBe('basemap-layer')
    expect(style.layers[1].id).toBe('carto-labels-layer')
    expect(style.sources['carto-labels'].tiles[0]).toContain('light_only_labels')
    expect(style.terrain).toBeUndefined()
  })

  it('adds voyager labels for hybrid and none for street', () => {
    const source = {
      tileUrl: 'https://example.com/{z}/{x}/{y}',
      tileSize: 512,
      maxzoom: 22,
      attribution: 'test',
      provider: 'google',
    }
    const hybrid = buildMapStyle(source, 'hybrid')
    expect(hybrid.layers).toHaveLength(2)
    expect(hybrid.sources['carto-labels'].tiles[0]).toContain('voyager_only_labels')

    const street = buildMapStyle(source, 'street')
    expect(street.layers).toHaveLength(1)
    expect(street.sources['carto-labels']).toBeUndefined()
  })

  it('appends VITE_CARTO_API_KEY to label tile URLs when set', () => {
    const prev = import.meta.env.VITE_CARTO_API_KEY
    import.meta.env.VITE_CARTO_API_KEY = 'test-carto-key'
    try {
      const style = buildMapStyle({
        tileUrl: 'https://example.com/{z}/{x}/{y}',
        tileSize: 512,
        maxzoom: 22,
        attribution: 'test',
        provider: 'google',
      }, 'satellite')
      expect(style.sources['carto-labels'].tiles[0]).toContain('key=test-carto-key')
    } finally {
      if (prev === undefined) delete import.meta.env.VITE_CARTO_API_KEY
      else import.meta.env.VITE_CARTO_API_KEY = prev
    }
  })

  it('empty style has no sources', () => {
    const style = buildEmptyMapStyle()
    expect(style.sources).toEqual({})
    expect(style.layers).toEqual([])
  })
})

describe('getMapboxFallbackSource', () => {
  it('returns mapbox raster config or null based on env token', () => {
    const source = getMapboxFallbackSource('satellite')
    const token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN
    if (token) {
      expect(source?.provider).toBe('mapbox')
      expect(source?.tileUrl).toContain('mapbox.com')
      expect(source?.tileUrl).toContain(token)
    } else {
      expect(source).toBeNull()
    }
  })

  it('themes Mapbox street fallbacks and leaves satellite unchanged', () => {
    const token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN
    if (!token) return
    expect(getMapboxFallbackSource('street', 'light')?.tileUrl).toContain('streets-v12')
    expect(getMapboxFallbackSource('street', 'dark')?.tileUrl).toContain('dark-v11')
    expect(getMapboxFallbackSource('street', 'glass')?.tileUrl).toContain('dark-v11')
    const satelliteLight = getMapboxFallbackSource('satellite', 'light')
    const satelliteDark = getMapboxFallbackSource('satellite', 'dark')
    const satelliteGlass = getMapboxFallbackSource('satellite', 'glass')
    expect(satelliteLight?.tileUrl).toContain('mapbox.satellite')
    expect(satelliteLight?.tileUrl).toBe(satelliteDark?.tileUrl)
    expect(satelliteDark?.tileUrl).toBe(satelliteGlass?.tileUrl)
  })
})

describe('satellite style ignores UI theme', () => {
  it('builds the same satellite imagery and CARTO labels for every theme input', () => {
    const source = {
      tileUrl: 'https://example.com/sat/{z}/{x}/{y}',
      tileSize: 512,
      maxzoom: 22,
      attribution: 'test',
      provider: 'google',
    }
    const satellite = buildMapStyle(source, 'satellite')
    expect(satellite.sources.basemap.tiles[0]).toBe(source.tileUrl)
    expect(satellite.sources['carto-labels'].tiles[0]).toContain('light_only_labels')
    expect(satellite.layers.map((layer) => layer.id)).toEqual(['basemap-layer', 'carto-labels-layer'])
  })
})
