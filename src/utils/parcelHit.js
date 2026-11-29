/**
 * LandRecords tiles can carry the same lot twice: legacy source-layer
 * `parcel_us` and current source-layer `parcels`. Drawing both looks like a
 * double outline, and a tap can land on the older copy that still has the
 * previous owner.
 */

const SAME_LOT_AREA_RATIO = 0.75
const SAME_LOT_METERS = 20

function layerName(feature) {
  const direct = feature?.sourceLayer || feature?.layer?.['source-layer'] || ''
  if (direct === 'parcel_us' || direct === 'parcels') return direct
  const id = feature?.layer?.id || ''
  if (id === 'parcels-fill' || id === 'parcels-line') return 'parcel_us'
  if (id.startsWith('parcels-fill-') || id.startsWith('parcels-line-')) return 'parcels'
  return direct
}

function bboxOf(geometry) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const scan = (coords) => {
    if (!coords) return
    if (typeof coords[0] === 'number') {
      minX = Math.min(minX, coords[0])
      maxX = Math.max(maxX, coords[0])
      minY = Math.min(minY, coords[1])
      maxY = Math.max(maxY, coords[1])
      return
    }
    for (const c of coords) scan(c)
  }
  scan(geometry?.coordinates)
  if (minX === Infinity) return { area: Infinity, cx: 0, cy: 0 }
  return {
    area: (maxX - minX) * (maxY - minY),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  }
}

export function summarizeParcelFeature(feature) {
  const box = bboxOf(feature?.geometry)
  const lrid = String(feature?.properties?.lrid || feature?.properties?.LRID || feature?.id || '').trim()
  return { feature, layer: layerName(feature), lrid, ...box }
}

function metersBetween(a, b) {
  const lat = ((a.cy + b.cy) / 2) * Math.PI / 180
  const dx = (a.cx - b.cx) * 111320 * Math.cos(lat)
  const dy = (a.cy - b.cy) * 110540
  return Math.hypot(dx, dy)
}

/** Same id, or two outlines of one lot (similar size, almost the same center). */
export function isSameFootprint(a, b) {
  if (!a || !b) return false
  if (a.lrid && b.lrid && a.lrid === b.lrid) return true
  if (!Number.isFinite(a.area) || !Number.isFinite(b.area) || a.area <= 0 || b.area <= 0) return false
  const ratio = Math.min(a.area, b.area) / Math.max(a.area, b.area)
  if (ratio < SAME_LOT_AREA_RATIO) return false
  return metersBetween(a, b) <= SAME_LOT_METERS
}

/**
 * Hit to open. A legacy `parcel_us` twin of a `parcels` feature is dropped.
 * Otherwise the smallest footprint wins, so a lot beats a city or school polygon.
 */
export function pickParcelHit(features) {
  const items = (Array.isArray(features) ? features : [])
    .filter((f) => f && (f.properties || f.geometry))
    .map(summarizeParcelFeature)
  if (!items.length) return null
  if (items.length === 1) return items[0].feature
  const current = items.filter((d) => d.layer === 'parcels')
  const kept = items.filter((d) => {
    if (d.layer !== 'parcel_us') return true
    return !current.some((c) => isSameFootprint(c, d))
  })
  const pool = kept.length ? kept : items
  pool.sort((a, b) => a.area - b.area)
  return pool[0].feature
}

/** Other lot id stacked on the chosen hit, when it is a different record. */
export function alternateLridForHit(features, chosen) {
  if (!chosen) return ''
  const hit = summarizeParcelFeature(chosen)
  const items = (Array.isArray(features) ? features : []).map(summarizeParcelFeature)
  const other = items.find((d) => d.lrid && d.lrid !== hit.lrid && isSameFootprint(d, hit))
  return other?.lrid || ''
}

/** Legacy lrids whose outline is already drawn by the current `parcels` layer. */
export function legacyLridsCoveredByCurrent(features) {
  const items = (Array.isArray(features) ? features : []).map(summarizeParcelFeature).filter((d) => d.lrid)
  const current = items.filter((d) => d.layer === 'parcels')
  const hidden = []
  const seen = new Set()
  for (const d of items) {
    if (d.layer !== 'parcel_us' || seen.has(d.lrid)) continue
    if (!current.some((c) => isSameFootprint(c, d))) continue
    seen.add(d.lrid)
    hidden.push(d.lrid)
  }
  return hidden
}

function parsedTime(value) {
  const t = Date.parse(value || '')
  return Number.isFinite(t) ? t : 0
}

/**
 * Two assessor rows for one lot. The later sale is the current owner.
 * A tax-roll refresh can bump LAST_UPDATED on a row that still names the
 * previous owner, so the sale date wins, and LAST_UPDATED only breaks a tie.
 */
export function preferFresherAssessor(primary, alternate) {
  if (!primary?.properties) return primary || null
  if (!alternate?.properties) return primary
  const primarySale = parsedTime(primary.properties.SALE_DATE || primary.properties.saledate)
  const alternateSale = parsedTime(alternate.properties.SALE_DATE || alternate.properties.saledate)
  if (alternateSale > primarySale) return alternate
  if (primarySale > alternateSale) return primary
  const primaryUpdated = parsedTime(primary.properties.LAST_UPDATED || primary.properties.updated)
  const alternateUpdated = parsedTime(alternate.properties.LAST_UPDATED || alternate.properties.updated)
  if (alternateUpdated > primaryUpdated) return alternate
  return primary
}

/** Line opacity that drops the duplicate legacy outline. */
export function lineOpacityHidingDuplicates(opacityPercent) {
  const opacity = (opacityPercent ?? 80) / 100
  return [
    'case',
    ['boolean', ['feature-state', 'duplicate'], false],
    0,
    opacity,
  ]
}
