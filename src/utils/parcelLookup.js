/** Compare LandRecords parcel ids (lrid / parcelid) without case/whitespace drift. */
export function parcelIdsMatch(a, b) {
  if (a == null || b == null) return false
  const left = String(a).trim()
  const right = String(b).trim()
  if (!left || !right) return false
  return left.toLowerCase() === right.toLowerCase()
}

/**
 * LandRecords `lrid` is a UUID. Tax `parcelid` values (e.g. 00000119914000000) are
 * NOT valid WFS lrid filters — using them as lrid makes WFS miss and strict WMS
 * matching return null, leaving the UI stuck on address + assessed value only.
 */
export function isLandRecordsLrid(id) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(id || '').trim(),
  )
}

/** Only pass real UUID lrids into /api/parcel; otherwise look up by lat/lng. */
export function normalizeParcelLookupLrid(id) {
  const raw = String(id || '').trim()
  return isLandRecordsLrid(raw) ? raw : ''
}

/**
 * MapLibre `promoteId: lrid` can leave the UUID on `feature.id` while omitting
 * it from `properties`. Prefer properties.lrid, then a UUID feature.id.
 */
export function resolveFeatureLrid(feature) {
  const raw = feature?.properties || {}
  const fromProps = String(raw.lrid || raw.LRID || '').trim()
  if (isLandRecordsLrid(fromProps)) return fromProps
  if (feature?.id != null && feature.id !== '') {
    const fromId = String(feature.id).trim()
    if (isLandRecordsLrid(fromId)) return fromId
  }
  return fromProps || ''
}

export function featureMatchesLrid(feature, lrid) {
  const props = feature?.properties
  if (!props || !lrid) return false
  return parcelIdsMatch(props.lrid, lrid) || parcelIdsMatch(props.LRID, lrid)
}

function bboxArea(geometry) {
  if (!geometry?.coordinates) return Infinity
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const scan = (coords) => {
    if (typeof coords[0] === 'number') {
      minX = Math.min(minX, coords[0])
      maxX = Math.max(maxX, coords[0])
      minY = Math.min(minY, coords[1])
      maxY = Math.max(maxY, coords[1])
      return
    }
    for (const c of coords) scan(c)
  }
  scan(geometry.coordinates)
  if (minX === Infinity) return Infinity
  return (maxX - minX) * (maxY - minY)
}

/**
 * Pick a WMS/WFS GeoJSON feature for a map click.
 * When `lrid` is known (vector-tile hit), only that record is valid — overlapping
 * school/city/floodplain polygons are why Cedar Hill "fallback" data looked wrong.
 * With no lrid, prefer the smallest footprint (residential over school/city polys).
 */
export function pickParcelFeature(features, lrid) {
  const list = (Array.isArray(features) ? features : []).filter((f) => f?.properties)
  if (!list.length) return null
  if (lrid) return list.find((f) => featureMatchesLrid(f, lrid)) || null
  if (list.length === 1) return list[0]
  return [...list].sort((a, b) => bboxArea(a.geometry) - bboxArea(b.geometry))[0]
}

function featureCenter(feature) {
  const g = feature?.geometry
  if (!g?.coordinates) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const scan = (coords) => {
    if (typeof coords[0] === 'number') {
      minX = Math.min(minX, coords[0])
      maxX = Math.max(maxX, coords[0])
      minY = Math.min(minY, coords[1])
      maxY = Math.max(maxY, coords[1])
      return
    }
    for (const c of coords) scan(c)
  }
  scan(g.coordinates)
  if (minX === Infinity) return null
  return { lng: (minX + maxX) / 2, lat: (minY + maxY) / 2 }
}

/**
 * When the query point sits in a street gap (common in Burleson), WMS at that
 * exact pixel is empty. Prefer the nearest small parcel from a WFS bbox sweep.
 * Still respects strict lrid matching when provided.
 */
export function pickNearestParcelFeature(features, { lat, lng, lrid } = {}) {
  const list = (Array.isArray(features) ? features : []).filter((f) => f?.properties)
  if (!list.length) return null
  if (lrid) return list.find((f) => featureMatchesLrid(f, lrid)) || null
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return pickParcelFeature(list, null)
  }
  let best = null
  let bestScore = Infinity
  for (const f of list) {
    const c = featureCenter(f)
    if (!c) continue
    const dLat = c.lat - lat
    const dLng = c.lng - lng
    const dist2 = dLat * dLat + dLng * dLng
    // Prefer nearer parcels; break ties toward smaller footprints.
    const score = dist2 * 1e12 + bboxArea(f.geometry)
    if (score < bestScore) {
      bestScore = score
      best = f
    }
  }
  return best || pickParcelFeature(list, null)
}

export function propertiesMatchRequestedLrid(properties, lrid) {
  if (!lrid) return true
  if (!properties) return false
  return parcelIdsMatch(properties.lrid, lrid) || parcelIdsMatch(properties.LRID, lrid)
}
