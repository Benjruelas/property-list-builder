import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../../utils/contrast'
import { buildStreetBasemapStyle, streetPaletteForTheme } from '../streetBasemapStyle'

describe('buildStreetBasemapStyle', () => {
  it('builds a crisp vector style with roads, buildings, and labels', () => {
    const style = buildStreetBasemapStyle('light')
    expect(style.sources.openmaptiles.url).toContain('openfreemap.org/planet')
    expect(style.layers.map((layer) => layer.id)).toEqual(expect.arrayContaining([
      'building',
      'road-primary',
      'basemap-street-label',
      'basemap-housenumber',
      'basemap-poi-label',
    ]))
    expect(style.layers.some((layer) => layer.layout?.['icon-image'])).toBe(false)
  })

  it('keeps street text at least 4.5:1 and road lines at least 3:1 in every theme', () => {
    for (const theme of ['light', 'dark', 'glass']) {
      const palette = streetPaletteForTheme(theme)
      expect(contrastRatio(palette.label, palette.background)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(palette.roadPrimary, palette.background)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(palette.roadSecondary, palette.background)).toBeGreaterThanOrEqual(3)
    }
  })

  it('uses distinct palettes for light, dark, and glass', () => {
    expect(streetPaletteForTheme('light').background).toBe('#f6f7f4')
    expect(streetPaletteForTheme('dark').background).toBe('#0a0a0a')
    expect(streetPaletteForTheme('glass').background).toBe('#121826')
  })
})
