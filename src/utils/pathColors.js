import { contrastRatio, parseHexColor, rgbToHex } from './contrast'

/** Seed palette — extended automatically so every path gets a unique color. */
export const PATH_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899',
  '#06b6d4', '#f97316', '#6366f1', '#14b8a6', '#e11d48',
]

const GOLDEN_ANGLE = 137.508

function hslToHex(h, s, l) {
  const sat = s / 100
  const lit = l / 100
  const k = (n) => (n + h / 30) % 12
  const a = sat * Math.min(lit, 1 - lit)
  const f = (n) => lit - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  const toHex = (x) => Math.round(255 * x).toString(16).padStart(2, '0')
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`
}

/** Unique color for slot N (palette first, then golden-angle hues). */
export function colorAtIndex(index) {
  const i = Math.max(0, Number(index) || 0)
  if (i < PATH_COLORS.length) return PATH_COLORS[i]
  const hue = (i * GOLDEN_ANGLE) % 360
  return hslToHex(hue, 72, 52)
}

/** Oldest path → index 0; new paths append without reusing freed slots. */
export function sortPathsForColorAssignment(paths) {
  return [...(paths || [])].sort((a, b) => {
    const ta = new Date(a.createdAt || 0).getTime()
    const tb = new Date(b.createdAt || 0).getTime()
    if (ta !== tb) return ta - tb
    return String(a.id || '').localeCompare(String(b.id || ''))
  })
}

/** Map path id → unique hex color (no reuse among current paths). */
export function buildPathColorMap(paths) {
  const map = new Map()
  sortPathsForColorAssignment(paths).forEach((path, index) => {
    if (path?.id) map.set(path.id, colorAtIndex(index))
  })
  return map
}

export function getPathColor(pathId, colorMap) {
  if (colorMap?.get) return colorMap.get(pathId) ?? colorAtIndex(0)
  return colorAtIndex(0)
}

/** Map glow layer — 8-digit hex with ~30% alpha */
export function pathGlowFromColor(hex) {
  return `${hex || colorAtIndex(0)}4D`
}

const STREET_LIGHT_BASEMAP = '#f8f4f0'
const MIN_ROUTE_CONTRAST = 3

/**
 * Darken a route color until it clears 3:1 on the light street basemap.
 * Satellite, dark, and glass keep the original stroke.
 */
export function pathStrokeForBasemap(color, { mapStyle, uiTheme } = {}) {
  const hex = color || colorAtIndex(0)
  if (mapStyle !== 'street' || uiTheme !== 'light') return hex
  if (contrastRatio(hex, STREET_LIGHT_BASEMAP) >= MIN_ROUTE_CONTRAST) return hex
  const rgb = parseHexColor(hex)
  if (!rgb) return hex
  let next = rgb
  for (let step = 0; step < 16; step += 1) {
    next = next.map((channel) => channel * 0.82)
    const candidate = rgbToHex(next)
    if (contrastRatio(candidate, STREET_LIGHT_BASEMAP) >= MIN_ROUTE_CONTRAST) return candidate
  }
  return '#92400e'
}

/**
 * Dual casing under street routes so the line stays ≥3:1 on every surface.
 * Satellite keeps the original uncased stroke.
 */
export function pathCasingForBasemap({ mapStyle, uiTheme } = {}) {
  if (mapStyle !== 'street') return null
  if (uiTheme === 'light') return { outer: '#0f172a', inner: '#ffffff' }
  return { outer: '#020617', inner: '#f8fafc' }
}
