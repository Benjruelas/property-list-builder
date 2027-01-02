import { GLYPHS_URL } from './mapProviders'
import { satelliteLabelSourcesAndLayers } from './streetBasemapStyle'

/** Minimal style shown while basemap session loads (covered by AppLoadingScreen). */
export function buildEmptyMapStyle() {
  return {
    version: 8,
    sources: {},
    layers: [],
    glyphs: GLYPHS_URL,
  }
}

/**
 * Build a MapLibre GL style from a single raster basemap source.
 * @param {{ tileUrl: string, tileSize: number, maxzoom: number, attribution: string, provider: string }} basemapSource
 * @param {'satellite' | 'street' | 'hybrid'} mapStyleSetting
 */
export function buildMapStyle(basemapSource, mapStyleSetting) {
  const sourceId = 'basemap'
  const layerId = 'basemap-layer'

  const sources = {
    [sourceId]: {
      type: 'raster',
      tiles: [basemapSource.tileUrl],
      tileSize: basemapSource.tileSize,
      maxzoom: basemapSource.maxzoom,
      attribution: basemapSource.attribution,
    },
  }

  const layers = [
    {
      id: layerId,
      type: 'raster',
      source: sourceId,
    },
  ]

  // Satellite and hybrid imagery has no baked-in labels — overlay the same
  // theme-invariant vector street names, house numbers, and POIs used on street.
  if (mapStyleSetting === 'satellite' || mapStyleSetting === 'hybrid') {
    const labels = satelliteLabelSourcesAndLayers()
    Object.assign(sources, labels.sources)
    layers.push(...labels.layers)
    return {
      version: 8,
      sources,
      layers,
      glyphs: labels.glyphs,
    }
  }

  return {
    version: 8,
    sources,
    layers,
    glyphs: GLYPHS_URL,
  }
}
