import { describe, expect, it } from 'vitest'
import { CARTO_LABELS_LAYER_ID } from '@/config/mapProviders'
import { heatmapPaintForColor, heatmapZoomedOutOpacity, leadGlowPaint } from '../leadMapStyle'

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
})
