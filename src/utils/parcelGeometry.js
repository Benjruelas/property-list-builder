/** @returns {number|null} */
function finiteNum(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Ray-cast point-in-ring (lng/lat). Ring may be closed. */
function pointInRing(lng, lat, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = finiteNum(ring[i]?.[0])
    const yi = finiteNum(ring[i]?.[1])
    const xj = finiteNum(ring[j]?.[0])
    const yj = finiteNum(ring[j]?.[1])
    if (xi == null || yi == null || xj == null || yj == null) continue
    const intersect = ((yi > lat) !== (yj > lat))
      && (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || Number.EPSILON) + xi)
    if (intersect) inside = !inside
  }
  return inside
}

function ringsFromGeometry(geometry) {
  if (!geometry?.coordinates) return []
  const rings = []
  if (geometry.type === 'Polygon') {
    if (geometry.coordinates[0]?.length) rings.push(geometry.coordinates[0])
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) {
      if (poly?.[0]?.length) rings.push(poly[0])
    }
  }
  return rings
}

/** True when lng/lat sits inside any outer ring of the parcel geometry. */
export function pointInParcelGeometry(lng, lat, geometry) {
  const x = finiteNum(lng)
  const y = finiteNum(lat)
  if (x == null || y == null) return false
  return ringsFromGeometry(geometry).some((ring) => pointInRing(x, y, ring))
}

function stripClosedDuplicate(ring) {
  if (!ring?.length) return ring
  const first = ring[0]
  const last = ring[ring.length - 1]
  if (first?.[0] === last?.[0] && first?.[1] === last?.[1]) {
    return ring.slice(0, -1)
  }
  return ring
}

function averageOfRing(ring) {
  const coords = stripClosedDuplicate(ring)
  let sumLng = 0
  let sumLat = 0
  let count = 0
  for (const coord of coords) {
    if (!Array.isArray(coord) || coord.length < 2) continue
    const lng = finiteNum(coord[0])
    const lat = finiteNum(coord[1])
    if (lng == null || lat == null) continue
    sumLng += lng
    sumLat += lat
    count += 1
  }
  if (!count) return null
  return { lat: sumLat / count, lng: sumLng / count }
}

function bboxCenterOfRing(ring) {
  const coords = stripClosedDuplicate(ring)
  let minLng = Infinity
  let minLat = Infinity
  let maxLng = -Infinity
  let maxLat = -Infinity
  for (const coord of coords) {
    const lng = finiteNum(coord?.[0])
    const lat = finiteNum(coord?.[1])
    if (lng == null || lat == null) continue
    minLng = Math.min(minLng, lng)
    minLat = Math.min(minLat, lat)
    maxLng = Math.max(maxLng, lng)
    maxLat = Math.max(maxLat, lat)
  }
  if (minLng === Infinity) return null
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 }
}

/**
 * Point suitable for WMS GetFeatureInfo. Vertex averages of concave suburban
 * lots often land in the street — prefer a point known to be inside the ring.
 */
export function centroidFromGeometry(geometry) {
  const rings = ringsFromGeometry(geometry)
  if (!rings.length) return null

  for (const ring of rings) {
    const avg = averageOfRing(ring)
    if (avg && pointInRing(avg.lng, avg.lat, ring)) return avg
  }
  for (const ring of rings) {
    const box = bboxCenterOfRing(ring)
    if (box && pointInRing(box.lng, box.lat, ring)) return box
  }
  // Last resort: first vertex (always on the boundary; WMS bbox usually still hits).
  for (const ring of rings) {
    const coords = stripClosedDuplicate(ring)
    for (const coord of coords) {
      const lng = finiteNum(coord?.[0])
      const lat = finiteNum(coord?.[1])
      if (lng != null && lat != null) return { lat, lng }
    }
  }
  return null
}

/** Tile / canonical property centroid fields. */
export function centroidFromProperties(properties) {
  if (!properties) return null
  const lat =
    finiteNum(properties.centroidy)
    ?? finiteNum(properties.CENTROIDY)
    ?? finiteNum(properties.LATITUDE)
    ?? finiteNum(properties.latitude)
    ?? finiteNum(properties.lat)
  const lng =
    finiteNum(properties.centroidx)
    ?? finiteNum(properties.CENTROIDX)
    ?? finiteNum(properties.LONGITUDE)
    ?? finiteNum(properties.longitude)
    ?? finiteNum(properties.lon)
    ?? finiteNum(properties.lng)
  if (lat == null || lng == null) return null
  return { lat, lng }
}

/**
 * Best map anchor for a parcel.
 * Prefer a click/GPS point already inside the polygon (WMS-safe), then an
 * interior geometry point, then tile centroids, then any fallback coords.
 * @returns {{ lat: number, lng: number } | null}
 */
export function resolveParcelCenter(input) {
  if (input == null || typeof input !== 'object') return null

  const lat =
    finiteNum(input.lat)
    ?? finiteNum(input.latlng?.lat)
  const lng =
    finiteNum(input.lng)
    ?? finiteNum(input.latlng?.lng)
  const fallback = (lat != null && lng != null) ? { lat, lng } : null

  if (fallback && input.geometry && pointInParcelGeometry(fallback.lng, fallback.lat, input.geometry)) {
    return fallback
  }

  const fromGeometry = centroidFromGeometry(input.geometry)
  if (fromGeometry) return fromGeometry

  const fromProps = centroidFromProperties(input.properties)
  if (fromProps) return fromProps

  return fallback
}
