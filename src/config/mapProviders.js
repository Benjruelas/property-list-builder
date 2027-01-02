import { resolveApiUrl } from '../utils/apiBase'
import { normalizeUiTheme } from '../utils/uiTheme'

/** Map style settings (Settings panel) → Google session API mapType param */
export const MAP_STYLE_SETTINGS = ['satellite', 'street', 'hybrid']

export const GLYPHS_URL = 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf'

const CARTO_LABEL_TILE_TEMPLATES = {
  satellite: 'https://a.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}@2x.png',
  hybrid: 'https://a.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}@2x.png',
}

export const CARTO_LABEL_ATTRIBUTION = '&copy; OpenStreetMap &copy; CARTO'
/** Style layer id — keep lead heatmaps/dots below this so city names stay readable. */
export const CARTO_LABELS_LAYER_ID = 'carto-labels-layer'

function cartoApiKey() {
  return String(import.meta.env.VITE_CARTO_API_KEY || '').trim()
}

/**
 * Raster label overlays for satellite / hybrid (street basemaps include labels).
 * Unauthenticated cartocdn tiles show an "API key required" watermark — append
 * `?key=` from VITE_CARTO_API_KEY (free at https://carto.com/basemaps/apikey/).
 * @param {'satellite' | 'street' | 'hybrid'} mapStyleSetting
 * @returns {string | null}
 */
export function getCartoLabelTileUrl(mapStyleSetting) {
  const template = CARTO_LABEL_TILE_TEMPLATES[mapStyleSetting]
  if (!template) return null
  const key = cartoApiKey()
  if (!key) return template
  const sep = template.includes('?') ? '&' : '?'
  return `${template}${sep}key=${encodeURIComponent(key)}`
}

/** @deprecated Prefer getCartoLabelTileUrl(style) so the API key is applied. */
export const CARTO_LABEL_TILES = {
  get satellite() {
    return getCartoLabelTileUrl('satellite')
  },
  get hybrid() {
    return getCartoLabelTileUrl('hybrid')
  },
}

/** Parcel vector tiles (LandRecords via R2 cache). Absolute on native. */
export function parcelTileUrl() {
  // `v=4`: bust SW/browser caches after transient-403 / maxzoom-17 tile handling.
  return resolveApiUrl('/api/tiles?z={z}&x={x}&y={y}&v=4')
}

const MAPBOX_TOKEN = () => import.meta.env.VITE_MAPBOX_ACCESS_TOKEN || ''

/**
 * Mapbox raster fallback when Google session is unavailable.
 * Street follows the UI theme. Satellite and hybrid ignore theme.
 * @param {'satellite' | 'street' | 'hybrid'} mapStyleSetting
 * @param {string} [uiTheme]
 * @returns {{ tileUrl: string, tileSize: number, maxzoom: number, attribution: string, provider: 'mapbox' } | null}
 */
export function getMapboxFallbackSource(mapStyleSetting, uiTheme) {
  const token = MAPBOX_TOKEN()
  if (!token) return null

  if (mapStyleSetting === 'street') {
    const streetStyle = normalizeUiTheme(uiTheme) === 'light' ? 'streets-v12' : 'dark-v11'
    return {
      provider: 'mapbox',
      tileUrl: `https://api.mapbox.com/styles/v1/mapbox/${streetStyle}/tiles/512/{z}/{x}/{y}@2x?access_token=${token}`,
      tileSize: 512,
      maxzoom: 22,
      attribution: '&copy; Mapbox &copy; OpenStreetMap',
    }
  }

  return {
    provider: 'mapbox',
    tileUrl: `https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}@2x.jpg90?access_token=${token}`,
    tileSize: 512,
    maxzoom: 22,
    attribution: '&copy; Mapbox &copy; Maxar Technologies &copy; Airbus',
  }
}

/**
 * @param {{ tileUrl: string, tileSize?: number, maxzoom?: number, attribution?: string, provider: string }} source
 */
export function normalizeGoogleSource(source) {
  return {
    provider: source.provider || 'google',
    tileUrl: source.tileUrl,
    tileSize: source.tileSize ?? 512,
    maxzoom: source.maxzoom ?? 22,
    attribution: source.attribution ?? '&copy; Google',
  }
}
