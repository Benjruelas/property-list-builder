import { resolveApiUrl } from '../utils/apiBase'

/** Bright is a light street style without 3D buildings — better for parcel outlines. */
export const OPENFREEMAP_STREET_STYLE_URL = 'https://tiles.openfreemap.org/styles/bright'
export const OPENFREEMAP_STYLE_FETCH_TIMEOUT_MS = 8_000
export const OPENFREEMAP_CONFIG_FETCH_TIMEOUT_MS = 2_500
export const OPENFREEMAP_LOCAL_OVERRIDE_KEY = 'knockscout_openfreemap_street'
export const OPENFREEMAP_TILE_ERROR_FALLBACK_THRESHOLD = 4

export const OPENFREEMAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> '
  + '<a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> '
  + 'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>'

const OFF_VALUES = new Set(['0', 'false', 'off', 'no'])

/**
 * Treat unset as enabled. `0` / `false` / `off` / `no` disable.
 * @param {unknown} value
 * @param {boolean} [defaultValue]
 */
export function parseOpenFreeMapFlag(value, defaultValue = true) {
  if (value === undefined || value === null || String(value).trim() === '') return defaultValue
  return !OFF_VALUES.has(String(value).trim().toLowerCase())
}

export function isOpenFreeMapStreetBuildEnabled() {
  return parseOpenFreeMapFlag(import.meta.env.VITE_OPENFREEMAP_STREET, true)
}

/**
 * Query `?openfreemap=0` or localStorage `knockscout_openfreemap_street=0`
 * can disable street OpenFreeMap without a rebuild (QA / emergency).
 * @returns {boolean | null} null when no override is set
 */
export function readClientOpenFreeMapOverride() {
  if (typeof window === 'undefined') return null
  try {
    const params = new URLSearchParams(window.location.search)
    if (params.has('openfreemap')) {
      return parseOpenFreeMapFlag(params.get('openfreemap'), true)
    }
  } catch {
    /* ignore */
  }
  try {
    const stored = window.localStorage?.getItem(OPENFREEMAP_LOCAL_OVERRIDE_KEY)
    if (stored != null && stored !== '') return parseOpenFreeMapFlag(stored, true)
  } catch {
    /* ignore quota / private mode */
  }
  return null
}

export function isValidOpenFreeMapStyle(style) {
  return Boolean(
    style
    && style.version === 8
    && style.sources
    && typeof style.sources === 'object'
    && Array.isArray(style.layers)
    && style.layers.length > 0,
  )
}

/**
 * Stamp required attribution onto sources that omit it (Natural Earth raster).
 * MapLibre copies TileJSON attribution for the planet vector source.
 * @param {object} style
 */
export function adaptOpenFreeMapStyle(style) {
  const next = JSON.parse(JSON.stringify(style))
  next.metadata = {
    ...(next.metadata && typeof next.metadata === 'object' ? next.metadata : {}),
    'knockscout:provider': 'openfreemap',
    'knockscout:style': 'bright',
  }
  for (const source of Object.values(next.sources || {})) {
    if (source && typeof source === 'object' && !source.attribution) {
      source.attribution = OPENFREEMAP_ATTRIBUTION
    }
  }
  return next
}

export function isOpenFreeMapResourceError(err) {
  const url = String(err?.url || '')
  const message = String(err?.message || '')
  return url.includes('openfreemap.org') || message.includes('openfreemap.org')
}

async function fetchJsonWithTimeout(url, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal })
    return res
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Resolve whether street view should try OpenFreeMap.
 * Build flag and local QA override can force off. Server `FLAG_OPENFREEMAP_STREET=0`
 * can disable without shipping a new native binary (after the API deploy).
 * Unreachable config defaults to on so a config blip does not restore paid tiles.
 */
export async function resolveOpenFreeMapStreetEnabled(opts = {}) {
  if (!isOpenFreeMapStreetBuildEnabled()) return false
  const override = readClientOpenFreeMapOverride()
  if (override === false) return false

  const timeoutMs = opts.timeoutMs ?? OPENFREEMAP_CONFIG_FETCH_TIMEOUT_MS
  try {
    const res = await fetchJsonWithTimeout(resolveApiUrl('/api/map-config'), timeoutMs)
    if (res.ok) {
      const data = await res.json()
      if (data && data.openFreeMapStreet === false) return false
    }
  } catch {
    /* default on */
  }
  return true
}

/**
 * Fetch and validate the OpenFreeMap Bright style JSON.
 * @param {{ timeoutMs?: number, url?: string }} [opts]
 */
export async function fetchOpenFreeMapStreetStyle(opts = {}) {
  const timeoutMs = opts.timeoutMs ?? OPENFREEMAP_STYLE_FETCH_TIMEOUT_MS
  const url = opts.url || OPENFREEMAP_STREET_STYLE_URL
  const res = await fetchJsonWithTimeout(url, timeoutMs)
  if (!res.ok) {
    throw new Error(`OpenFreeMap style HTTP ${res.status}`)
  }
  const style = await res.json()
  if (!isValidOpenFreeMapStyle(style)) {
    throw new Error('Invalid OpenFreeMap style')
  }
  return adaptOpenFreeMapStyle(style)
}
