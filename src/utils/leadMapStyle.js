import { hexToRgba } from './leadStatusMapColors'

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

/** Highest zoomed-out heatmap opacity (stops at DOTS_MIN_ZOOM). */
export function heatmapZoomedOutOpacity(paint = heatmapPaintForColor('#000000')) {
  const opacity = paint['heatmap-opacity']
  const idx = opacity.indexOf(DOTS_MIN_ZOOM)
  return idx >= 0 ? Number(opacity[idx + 1]) : NaN
}
