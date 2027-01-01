import { resolveApiUrl } from './apiBase'
import { apiAuthHeaders } from './apiAuthHeaders'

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

/** Occupancy is tap-only: remember mailing/homestead from a parcel-detail tap. */
export function rememberOccupancyFromParcel({ raw, parcelId } = {}) {
  const lrid = String(raw?.lrid || raw?.LRID || parcelId || '').trim()
  if (!lrid) return
  rememberOccupancyMap({
    [lrid]: {
      owneraddr: raw?.owneraddr || raw?.OWNERADDR || '',
      homestead_exemption: raw?.homestead_exemption ?? raw?.HOMESTEAD_EXEMPTION ?? '',
    },
  })
}

function roundBound(n) {
  return Math.round(Number(n) * 1e4) / 1e4
}

/**
 * Fetch mailing/homestead for one tapped parcel. Viewport occupancy is not
 * requested here — live occupancy stays tap-only and is capped server-side.
 */
export async function fetchTappedParcelOccupancy({ lrid, west, south, east, north, z, signal } = {}) {
  const params = new URLSearchParams()
  if (lrid) params.set('lrid', String(lrid))
  if ([west, south, east, north].every(Number.isFinite)) {
    params.set('west', String(roundBound(west)))
    params.set('south', String(roundBound(south)))
    params.set('east', String(roundBound(east)))
    params.set('north', String(roundBound(north)))
  }
  if (Number.isFinite(Number(z))) params.set('z', String(Math.round(Number(z))))
  if (![...params.keys()].length) return {}

  const res = await fetch(resolveApiUrl(`/api/parcel-bbox?${params}`), {
    signal,
    headers: await apiAuthHeaders(),
  })
  if (!res.ok) return {}
  const data = await res.json()
  const occupancy = data?.occupancy && typeof data.occupancy === 'object' ? data.occupancy : {}
  rememberOccupancyMap(occupancy)
  return occupancy
}

/** @deprecated Viewport occupancy is no longer fetched; kept for label refresh callers. */
export async function fetchViewportOccupancy() {
  return occupancyCacheSnapshot()
}
