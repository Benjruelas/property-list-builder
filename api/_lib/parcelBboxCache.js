import { bboxObjectKey } from './parcelCachePolicy.js'
import { tileBounds } from '../../shared/parcelGrid.js'

async function readStale(getStale, key) {
  if (typeof getStale !== 'function') return null
  try {
    return await getStale(key)
  } catch (error) {
    console.warn('parcel bbox stale read failed', error?.message || error)
    return null
  }
}

/**
 * Load occupancy for a fixed set of z/x/y chunks. R2 is checked per chunk.
 * The provider is called only for chunks that miss, and only when the
 * upstream budget allows it. A spent budget serves a stale chunk when one
 * exists and never calls the provider.
 */
export async function loadOccupancyChunks({
  tiles,
  get,
  put,
  fetchChunk,
  allowUpstream,
  getStale,
}) {
  const occupancy = {}
  let hits = 0
  let upstream = 0
  let limited = null
  for (const tile of tiles) {
    const key = bboxObjectKey(tile.z, tile.x, tile.y)
    let cached = null
    try {
      cached = await get(key)
    } catch (error) {
      console.warn('parcel bbox cache read failed', error?.message || error)
    }
    if (cached != null) {
      Object.assign(occupancy, decodeOccupancy(cached))
      hits += 1
      continue
    }
    if (limited) {
      const stale = await readStale(getStale, key)
      if (stale != null) {
        Object.assign(occupancy, decodeOccupancy(stale))
        hits += 1
      }
      continue
    }
    const gate = await allowUpstream(tile)
    if (!gate?.allowed) {
      limited = gate
      const stale = await readStale(getStale, key)
      if (stale != null) {
        Object.assign(occupancy, decodeOccupancy(stale))
        hits += 1
      }
      continue
    }
    const fresh = await fetchChunk(tile, tileBounds(tile.z, tile.x, tile.y))
    upstream += 1
    const body = JSON.stringify(fresh && typeof fresh === 'object' ? fresh : {})
    try {
      await put(key, body)
    } catch (error) {
      console.warn('parcel bbox cache write failed', error?.message || error)
    }
    Object.assign(occupancy, decodeOccupancy(body))
  }
  return {
    occupancy,
    hits,
    upstream,
    limited: Boolean(limited),
    retryAfter: limited?.retryAfter || 0,
    status: limited?.status,
    scope: limited?.scope,
  }
}

function decodeOccupancy(body) {
  try {
    const text = Buffer.isBuffer(body) ? body.toString('utf8') : String(body || '')
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed
  } catch {
    return {}
  }
}
