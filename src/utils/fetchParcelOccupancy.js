import { resolveApiUrl } from './apiBase'
import { noteParcelBudget, parcelBudgetActive } from './parcelBudget.js'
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
  if (parcelBudgetActive()) {
    return { occupancy: {}, key: decision.key, fetched: false, unavailable: true }
  }
  const params = new URLSearchParams({ tiles: tileQueryValue(tiles) })
  let res
  try {
    res = await fetch(resolveApiUrl(`/api/parcel-bbox?${params}`), { signal })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    return { occupancy: {}, key: previousKey, fetched: false }
  }
  if (res.status === 429 || res.status === 503) {
    let retryAfter = Number(res.headers?.get?.('Retry-After'))
    try {
      const data = await res.json()
      const fromBody = Number(data?.retryAfter)
      if (Number.isFinite(fromBody) && fromBody > 0) retryAfter = fromBody
    } catch {
      // Retry-After is enough when the body is empty.
    }
    noteParcelBudget({ retryAfter })
    return { occupancy: {}, key: decision.key, fetched: false, unavailable: true }
  }
  if (!res.ok) return { occupancy: {}, key: previousKey, fetched: false }
  const data = await res.json()
  const occupancy = data?.occupancy && typeof data.occupancy === 'object' ? data.occupancy : {}
  rememberOccupancyMap(occupancy)
  return { occupancy, key: decision.key, fetched: true }
}
