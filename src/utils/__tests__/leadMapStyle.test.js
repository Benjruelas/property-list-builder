import { describe, expect, it } from 'vitest'
import { CARTO_LABELS_LAYER_ID } from '@/config/mapProviders'
import {
  ensureLeadMapLayers,
  heatmapPaintForColor,
  heatmapZoomedOutOpacity,
  LEAD_GLOW_LAYER_ID,
  LEAD_MAP_SOURCE_ID,
  leadGlowPaint,
} from '../leadMapStyle'

describe('leadMapStyle', () => {
  it('keeps zoomed-out heatmap translucent so city names stay readable', () => {
    const paint = heatmapPaintForColor('#3b82f6')
    expect(heatmapZoomedOutOpacity(paint)).toBeLessThanOrEqual(0.4)
    const colors = paint['heatmap-color']
    expect(colors[colors.length - 1]).toMatch(/rgba\([^)]+0\.42\)/)
  })

  it('keeps mid-zoom glow lighter than the previous 0.55 stop', () => {
    const glow = leadGlowPaint()
    const opacity = glow['circle-opacity']
    const zoom12 = opacity.indexOf(12)
    expect(opacity[zoom12 + 1]).toBeLessThanOrEqual(0.35)
  })

  it('exposes the CARTO labels layer id for stacking under city names', () => {
    expect(CARTO_LABELS_LAYER_ID).toBe('carto-labels-layer')
  })

  it('re-adds the lead glow layer after a style swap', () => {
    const layers = new Map()
    const map = {
      style: {},
      getSource: (id) => (id === LEAD_MAP_SOURCE_ID ? { id } : undefined),
      getLayer: (id) => layers.get(id),
      addLayer: (layer) => { layers.set(layer.id, layer) },
    }
    expect(map.getLayer(LEAD_GLOW_LAYER_ID)).toBeUndefined()
    expect(ensureLeadMapLayers(map)).toBe(true)
    expect(map.getLayer(LEAD_GLOW_LAYER_ID)?.id).toBe(LEAD_GLOW_LAYER_ID)
  })
})
