import { resolveApiUrl } from './apiBase'
import {
  OCCUPANCY_MIN_ZOOM,
  shouldFetchOccupancy,
  tileQueryValue,
  tilesCoveringBbox,
} from '../../shared/parcelGrid.js'

const occupancyByLrid = new Map()
const MAX_CACHE = 2500

export function getCachedOccupancy(lrid) {
  if (!lrid) return null
  return occupancyByLrid.get(String(lrid)) || null
}

export function occupancyCacheSize() {
  return occupancyByLrid.size
}

export function rememberOccupancyMap(occupancy = {}) {
  for (const [lrid, value] of Object.entries(occupancy)) {
    if (!lrid || !value || typeof value !== 'object') continue
    occupancyByLrid.set(String(lrid), {
      owneraddr: value.owneraddr || '',
      homestead_exemption: value.homestead_exemption || '',
    })
  }
  while (occupancyByLrid.size > MAX_CACHE) {
    const oldest = occupancyByLrid.keys().next().value
    occupancyByLrid.delete(oldest)
  }
}

export function occupancyCacheSnapshot() {
  return occupancyByLrid
}

export function clearOccupancyCache() {
  occupancyByLrid.clear()
}

function roundBound(n) {
  return Math.round(Number(n) * 1e4) / 1e4
}

/**
 * Fetch mailing/homestead for the viewport so house-number labels can show OO icons.
 * The viewport is snapped to z16 chunks. The same chunk list is one cache key
 * for the browser, the service worker, and the CDN.
 */
export async function fetchViewportOccupancy({
  west,
  south,
  east,
  north,
  zoom,
  signal,
  previousKey = '',
}) {
  if (typeof zoom === 'number' && zoom < OCCUPANCY_MIN_ZOOM) {
    return { occupancy: {}, key: previousKey, fetched: false }
  }
  const tiles = tilesCoveringBbox({
    west: roundBound(west),
    south: roundBound(south),
    east: roundBound(east),
    north: roundBound(north),
  })
  const decision = shouldFetchOccupancy({ zoom, tiles, previousKey })
  if (!decision.fetch) return { occupancy: {}, key: decision.key, fetched: false }
  const params = new URLSearchParams({ tiles: tileQueryValue(tiles) })
  const res = await fetch(resolveApiUrl(`/api/parcel-bbox?${params}`), { signal })
  if (!res.ok) return { occupancy: {}, key: previousKey, fetched: false }
  const data = await res.json()
  const occupancy = data?.occupancy && typeof data.occupancy === 'object' ? data.occupancy : {}
  rememberOccupancyMap(occupancy)
  return { occupancy, key: decision.key, fetched: true }
}
