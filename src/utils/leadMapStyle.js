import { hexToRgba } from './leadStatusMapColors'
import { safeGetLayer } from './mapLayer'

export const HEATMAP_MAX_ZOOM = 12
export const DOTS_MIN_ZOOM = 10
export const PARCEL_CLOSE_ZOOM = 17

/**
 * Zoomed-out lead heatmap. Stay translucent so CARTO city names remain readable
 * when the label layer is stacked above these blobs.
 */
export function heatmapPaintForColor(hex) {
  return {
    'heatmap-weight': ['get', 'weight'],
    'heatmap-intensity': [
      'interpolate', ['linear'], ['zoom'],
      1, 0.45,
      8, 0.75,
      HEATMAP_MAX_ZOOM, 0.95,
    ],
    'heatmap-radius': [
      'interpolate', ['linear'], ['zoom'],
      1, 12,
      8, 22,
      HEATMAP_MAX_ZOOM, 28,
    ],
    'heatmap-opacity': [
      'interpolate', ['linear'], ['zoom'],
      DOTS_MIN_ZOOM, 0.38,
      11, 0.2,
      HEATMAP_MAX_ZOOM, 0,
    ],
    'heatmap-color': [
      'interpolate', ['linear'], ['heatmap-density'],
      0, 'rgba(0,0,0,0)',
      0.2, hexToRgba(hex, 0.08),
      0.45, hexToRgba(hex, 0.18),
      0.75, hexToRgba(hex, 0.3),
      1, hexToRgba(hex, 0.42),
    ],
  }
}

export function leadGlowPaint() {
  return {
    'circle-color': ['get', 'color'],
    'circle-radius': [
      'interpolate', ['linear'], ['zoom'],
      DOTS_MIN_ZOOM, 10,
      15, 16,
      PARCEL_CLOSE_ZOOM, 12,
      18, 10,
    ],
    'circle-blur': 0.85,
    'circle-opacity': [
      'interpolate', ['linear'], ['zoom'],
      DOTS_MIN_ZOOM, 0,
      11, 0.18,
      12, 0.32,
      15, 0.5,
      PARCEL_CLOSE_ZOOM, 0.35,
      18, 0.28,
    ],
  }
}

export const LEAD_MAP_SOURCE_ID = 'leads-map'
export const LEAD_GLOW_LAYER_ID = 'leads-map-glow'
export const LEAD_CORE_LAYER_ID = 'leads-map-core'
export const LEAD_ICON_LAYER_ID = 'leads-map-icon'

/**
 * Re-add the lead glow (and sibling) layers after a basemap style swap.
 * react-map-gl usually restores them, but a click during the swap can query
 * a style that no longer has `leads-map-glow`.
 */
export function ensureLeadMapLayers(map, { visible = true, beforeId } = {}) {
  if (!map || typeof map.getSource !== 'function') return false
  let source
  try {
    source = map.getSource(LEAD_MAP_SOURCE_ID)
  } catch {
    return false
  }
  if (!source) return false

  const visibility = visible ? 'visible' : 'none'
  const add = (layer) => {
    if (safeGetLayer(map, layer.id)) return
    try {
      if (beforeId && safeGetLayer(map, beforeId)) map.addLayer(layer, beforeId)
      else map.addLayer(layer)
    } catch {
      /* style not ready */
    }
  }

  add({
    id: LEAD_GLOW_LAYER_ID,
    type: 'circle',
    source: LEAD_MAP_SOURCE_ID,
    minzoom: DOTS_MIN_ZOOM,
    layout: { visibility },
    paint: leadGlowPaint(),
  })
  add({
    id: LEAD_CORE_LAYER_ID,
    type: 'circle',
    source: LEAD_MAP_SOURCE_ID,
    minzoom: DOTS_MIN_ZOOM,
    layout: { visibility },
    paint: {
      'circle-color': ['get', 'color'],
      'circle-radius': 6,
      'circle-stroke-width': 1.5,
      'circle-stroke-color': '#ffffff',
    },
  })
  add({
    id: LEAD_ICON_LAYER_ID,
    type: 'symbol',
    source: LEAD_MAP_SOURCE_ID,
    minzoom: DOTS_MIN_ZOOM,
    layout: {
      visibility,
      'icon-image': 'leads-map-user-icon',
      'icon-size': 0.45,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  })
  return Boolean(safeGetLayer(map, LEAD_GLOW_LAYER_ID))
}

/** Highest zoomed-out heatmap opacity (stops at DOTS_MIN_ZOOM). */
export function heatmapZoomedOutOpacity(paint = heatmapPaintForColor('#000000')) {
  const opacity = paint['heatmap-opacity']
  const idx = opacity.indexOf(DOTS_MIN_ZOOM)
  return idx >= 0 ? Number(opacity[idx + 1]) : NaN
}
