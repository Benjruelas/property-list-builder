import { resolveApiUrl } from './apiBase'

/**
 * Viewport occupancy lookups are off. A bbox that requests owner mailing
 * fields bills one details lookup per returned parcel, so this never calls
 * /api/parcel-bbox.
 */
export async function fetchViewportOccupancy() {
  return { occupancy: {}, key: '', fetched: false }
}

/**
 * One occupancy lookup for a parcel the user just tapped.
 * Never calls /api/parcel-bbox.
 */
export async function fetchParcelOccupancy({ lat, lng, lrid, owner, token, signal } = {}) {
  if (!lrid) return null
  const params = new URLSearchParams()
  if (Number.isFinite(lat)) params.set('lat', String(lat))
  if (Number.isFinite(lng)) params.set('lng', String(lng))
  params.set('lrid', String(lrid))
  if (owner) params.set('owner', String(owner))
  let res
  try {
    res = await fetch(resolveApiUrl(`/api/parcel-occupancy?${params}`), {
      signal,
      cache: 'no-store',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    return null
  }
  let data = null
  try { data = await res.json() } catch { data = null }
  if (!res.ok || !data) return null
  const ownerOccupied = data.ownerOccupied === 'Yes' || data.ownerOccupied === 'No'
    ? data.ownerOccupied
    : null
  return {
    ownerOccupied,
    limitReached: data.limitReached === true,
    cached: data.cached === true,
    stale: data.stale === true,
    note: typeof data.note === 'string' ? data.note : '',
  }
}
