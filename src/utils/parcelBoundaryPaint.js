import { normalizeUiTheme } from './uiTheme'
import { blendedContrast, contrastRatio, parseHexColor, rgbToHex } from './contrast'

const STREET_DARK_BASEMAP = '#0c0c0c'
const STREET_GLASS_BASEMAP = '#121826'
const MIN_PARCEL_CONTRAST = 3

function lightenUntilContrast(color, background, opacity) {
  const rgb = parseHexColor(color)
  if (!rgb) return color
  let next = rgb
  for (let step = 0; step < 16; step += 1) {
    if (blendedContrast(next, background, opacity) >= MIN_PARCEL_CONTRAST) {
      return rgbToHex(next)
    }
    next = next.map((channel) => channel + (255 - channel) * 0.18)
  }
  return rgbToHex(next)
}

/**
 * Dual casing under street parcel lines. Satellite stays uncased.
 * Outer and inner rings keep a ≥3:1 edge on both pale and dark surfaces.
 */
export function parcelCasingForBasemap({ mapStyle, uiTheme } = {}) {
  if (mapStyle !== 'street') return null
  const theme = normalizeUiTheme(uiTheme)
  if (theme === 'light') return { outer: '#0f172a', inner: '#ffffff' }
  return { outer: '#f8fafc', inner: '#020617' }
}

/**
 * Parcel outline paint for the active basemap.
 * Satellite / hybrid keep the user's color and opacity.
 * Street raises opacity so the stroke stays solid over every surface it crosses.
 * Street dark and glass also lighten the stroke when needed for 3:1 on the base.
 */
export function parcelBoundaryPaint({
  color = '#2563eb',
  opacity = 80,
  mapStyle = 'satellite',
  uiTheme = 'dark',
} = {}) {
  const nextColor = color || '#2563eb'
  const nextOpacity = Number.isFinite(Number(opacity)) ? Number(opacity) : 80
  if (mapStyle !== 'street') {
    return { color: nextColor, opacity: nextOpacity }
  }
  const theme = normalizeUiTheme(uiTheme)
  const streetOpacity = Math.max(nextOpacity, 100)
  if (theme === 'light') {
    return { color: nextColor, opacity: streetOpacity }
  }

  const background = theme === 'glass' ? STREET_GLASS_BASEMAP : STREET_DARK_BASEMAP
  const opacity01 = Math.max(0, Math.min(1, streetOpacity / 100))
  if (blendedContrast(nextColor, background, opacity01) >= MIN_PARCEL_CONTRAST) {
    return { color: nextColor, opacity: streetOpacity }
  }

  for (let candidate = Math.max(streetOpacity, 80); candidate <= 100; candidate += 5) {
    if (blendedContrast(nextColor, background, candidate / 100) >= MIN_PARCEL_CONTRAST) {
      return { color: nextColor, opacity: candidate }
    }
  }

  const lifted = lightenUntilContrast(nextColor, background, 1)
  return { color: lifted, opacity: 100 }
}

export function parcelBoundaryContrast(paint, background) {
  return blendedContrast(paint.color, background, (paint.opacity ?? 80) / 100)
}

export function solidContrast(color, background) {
  return contrastRatio(color, background)
}
