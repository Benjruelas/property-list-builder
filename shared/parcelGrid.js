/**
 * Fixed Web Mercator grid for parcel occupancy chunks.
 * z16 tiles are a few city blocks, so nearby viewports share keys.
 */

export const OCCUPANCY_ZOOM = 16
export const MAX_OCCUPANCY_TILES = 4
/** House-number / owner-occupied icons are not drawn below this map zoom. */
export const OCCUPANCY_MIN_ZOOM = 17

export function tileXY(lon, lat, zoom) {
  const z = zoom >>> 0
  const n = 2 ** z
  const x = Math.floor(((Number(lon) + 180) / 360) * n)
  const rad = (Number(lat) * Math.PI) / 180
  const y = Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
  )
  return {
    z,
    x: clampTile(x, n),
    y: clampTile(y, n),
  }
}

function clampTile(value, n) {
  if (!Number.isFinite(value)) return 0
  return Math.min(n - 1, Math.max(0, value))
}

export function latFromTileY(y, zoom) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom
  return (180 / Math.PI) * Math.atan(Math.sinh(n))
}

export function tileBounds(z, x, y) {
  const n = 2 ** z
  return {
    west: (x / n) * 360 - 180,
    east: ((x + 1) / n) * 360 - 180,
    north: latFromTileY(y, z),
    south: latFromTileY(y + 1, z),
  }
}

/**
 * Tiles covering a viewport. Null when the span is wider than the cap,
 * which means the map is zoomed out and should not call the provider.
 */
export function tilesCoveringBbox(bbox, zoom = OCCUPANCY_ZOOM, maxTiles = MAX_OCCUPANCY_TILES) {
  const west = Number(bbox?.west)
  const south = Number(bbox?.south)
  const east = Number(bbox?.east)
  const north = Number(bbox?.north)
  if (![west, south, east, north].every(Number.isFinite)) return null
  if (east <= west || north <= south) return null
  const nw = tileXY(west, north, zoom)
  const se = tileXY(east, south, zoom)
  const x0 = Math.min(nw.x, se.x)
  const x1 = Math.max(nw.x, se.x)
  const y0 = Math.min(nw.y, se.y)
  const y1 = Math.max(nw.y, se.y)
  const count = (x1 - x0 + 1) * (y1 - y0 + 1)
  if (count <= 0 || count > maxTiles) return null
  const tiles = []
  for (let x = x0; x <= x1; x += 1) {
    for (let y = y0; y <= y1; y += 1) tiles.push({ z: zoom, x, y })
  }
  tiles.sort((a, b) => a.x - b.x || a.y - b.y)
  return tiles
}

export function tileQueryValue(tiles) {
  return (tiles || []).map((tile) => `${tile.z}/${tile.x}/${tile.y}`).join(',')
}

export function parseTileQuery(value, { zoom = OCCUPANCY_ZOOM, maxTiles = MAX_OCCUPANCY_TILES } = {}) {
  const raw = String(value || '').trim()
  if (!raw) return null
  const parts = raw.split(',').map((part) => part.trim()).filter(Boolean)
  if (!parts.length || parts.length > maxTiles) return null
  const tiles = []
  const seen = new Set()
  for (const part of parts) {
    const match = part.match(/^(\d+)\/(\d+)\/(\d+)$/)
    if (!match) return null
    const z = Number(match[1])
    const x = Number(match[2])
    const y = Number(match[3])
    if (z !== zoom) return null
    const n = 2 ** z
    if (x < 0 || y < 0 || x >= n || y >= n) return null
    const key = `${z}/${x}/${y}`
    if (seen.has(key)) continue
    seen.add(key)
    tiles.push({ z, x, y })
  }
  tiles.sort((a, b) => a.x - b.x || a.y - b.y)
  return tiles
}

export function shouldFetchOccupancy({ zoom, tiles, previousKey }) {
  if (typeof zoom === 'number' && Number.isFinite(zoom) && zoom < OCCUPANCY_MIN_ZOOM) {
    return { fetch: false, key: previousKey || '' }
  }
  if (!tiles?.length) return { fetch: false, key: previousKey || '' }
  const key = tileQueryValue(tiles)
  if (key && key === previousKey) return { fetch: false, key }
  return { fetch: true, key }
}
