/** WCAG relative luminance and contrast helpers for map overlay paint. */

function channelLuminance(value) {
  const c = Number(value) / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function parseHexColor(hex) {
  const raw = String(hex || '').trim().replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return null
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ]
}

export function rgbToHex([r, g, b]) {
  return `#${[r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`
}

export function relativeLuminance(rgb) {
  if (!rgb) return 0
  const [r, g, b] = rgb
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b)
}

export function contrastRatio(foreground, background) {
  const fg = Array.isArray(foreground) ? foreground : parseHexColor(foreground)
  const bg = Array.isArray(background) ? background : parseHexColor(background)
  if (!fg || !bg) return 1
  const lighter = Math.max(relativeLuminance(fg), relativeLuminance(bg))
  const darker = Math.min(relativeLuminance(fg), relativeLuminance(bg))
  return (lighter + 0.05) / (darker + 0.05)
}

/** Blend a stroke onto a basemap color at the given opacity (0–1). */
export function blendOver(foreground, background, opacity) {
  const fg = Array.isArray(foreground) ? foreground : parseHexColor(foreground)
  const bg = Array.isArray(background) ? background : parseHexColor(background)
  if (!fg || !bg) return bg || fg
  const a = Math.max(0, Math.min(1, Number(opacity)))
  return fg.map((channel, i) => channel * a + bg[i] * (1 - a))
}

export function blendedContrast(foreground, background, opacity) {
  return contrastRatio(blendOver(foreground, background, opacity), background)
}
