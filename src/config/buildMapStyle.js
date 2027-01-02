import { GLYPHS_URL } from './mapProviders'
import { buildStreetLabelLayers, satelliteLabelSourcesAndLayers, OPENFREEMAP_PLANET_URL, OPENFREEMAP_GLYPHS_URL } from './streetBasemapStyle'
import { normalizeUiTheme } from '../utils/uiTheme'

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
export function buildMapStyle(basemapSource, mapStyleSetting, options = {}) {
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

  // Raster street fallbacks (Google / Mapbox) bake labels into the tiles.
  // Overlay the same bright vector labels used on OpenFreeMap so dark and
  // glass fallbacks stay readable when the raster glyphs are dim.
  if (mapStyleSetting === 'street') {
    const theme = normalizeUiTheme(options.uiTheme)
    sources.openmaptiles = {
      type: 'vector',
      url: OPENFREEMAP_PLANET_URL,
    }
    layers.push(...buildStreetLabelLayers(theme))
    return {
      version: 8,
      sources,
      layers,
      glyphs: OPENFREEMAP_GLYPHS_URL,
    }
  }

  return {
    version: 8,
    sources,
    layers,
    glyphs: GLYPHS_URL,
  }
}
