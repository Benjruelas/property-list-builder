import { bboxObjectKey } from './parcelCachePolicy.js'
import { tileBounds } from '../../shared/parcelGrid.js'

/**
 * Load occupancy for a fixed set of z/x/y chunks. R2 is checked per chunk.
 * The provider is called only for chunks that miss, and only when the
 * upstream budget allows it.
 */
export async function loadOccupancyChunks({
  tiles,
  get,
  put,
  fetchChunk,
  allowUpstream,
}) {
  const occupancy = {}
  let hits = 0
  let upstream = 0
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
    const gate = await allowUpstream(tile)
    if (!gate?.allowed) {
      return {
        occupancy,
        hits,
        upstream,
        limited: true,
        retryAfter: gate?.retryAfter || 3600,
      }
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
  return { occupancy, hits, upstream, limited: false, retryAfter: 0 }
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
