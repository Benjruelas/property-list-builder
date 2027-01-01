import { pickParcelFeature, featureMatchesLrid } from './parcelLookup.js'
import { ownerNamesMatch } from './occupancyFields.js'
import { normalizeAddressCore } from '../../src/utils/ownerOccupied.js'

/** Same WMS endpoint and pixel query /api/parcel uses after an id lookup misses. */
export const PARCEL_WMS_URL = 'https://api.landrecords.us/pro/wms'
export const WMS_BBOX_DELTA = 0.00015

/**
 * One GetFeatureInfo at the tap. This is a single PARCEL_DETAILS lookup.
 * info_format=application/json returns the GeoJSON FeatureCollection
 * /api/parcel reads. No outFields, no count, no filter XML, no resourceId.
 *
 * A z16 tile lrid is not always the WFS feature id. resourceId of that tile
 * id came back 200 with features: [] for 912 Linden Dr. GetFeatureInfo does
 * not look the parcel up by that id. It reads the parcel under the click.
 */
export function wmsGetFeatureInfoUrl(lat, lng) {
  const minLat = lat - WMS_BBOX_DELTA
  const maxLat = lat + WMS_BBOX_DELTA
  const minLon = lng - WMS_BBOX_DELTA
  const maxLon = lng + WMS_BBOX_DELTA
  const url = new URL(PARCEL_WMS_URL)
  url.searchParams.set('service', 'WMS')
  url.searchParams.set('version', '1.3.0')
  url.searchParams.set('request', 'GetFeatureInfo')
  url.searchParams.set('layers', 'pro:parcel_us')
  url.searchParams.set('query_layers', 'pro:parcel_us')
  url.searchParams.set('crs', 'EPSG:4326')
  url.searchParams.set('bbox', `${minLat},${minLon},${maxLat},${maxLon}`)
  url.searchParams.set('width', '101')
  url.searchParams.set('height', '101')
  url.searchParams.set('i', '50')
  url.searchParams.set('j', '50')
  url.searchParams.set('info_format', 'application/json')
  url.searchParams.set('feature_count', '10')
  return url.toString()
}

/**
 * Prefer the feature whose lrid matches the tile. When none do, the tile id
 * is not the provider id (the 912 Linden / Burleson mismatch). The click is
 * on the fill, so take the smallest parcel in the response, the same rule
 * /api/parcel uses when it has no lrid.
 */
function situsOf(feature) {
  const props = feature?.properties || {}
  return props.parceladdr || props.SITUS_ADDR || props.SITE_ADDR || props.ADDRESS || ''
}

export function addressesMatch(tileAddress, providerAddress) {
  const tile = normalizeAddressCore(tileAddress)
  const provider = normalizeAddressCore(providerAddress)
  if (!tile || !provider) return false
  return tile === provider || tile.includes(provider) || provider.includes(tile)
}

function ringContains(lng, lat, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = Number(ring[i]?.[0])
    const yi = Number(ring[i]?.[1])
    const xj = Number(ring[j]?.[0])
    const yj = Number(ring[j]?.[1])
    if (![xi, yi, xj, yj].every(Number.isFinite)) continue
    const intersect = ((yi > lat) !== (yj > lat))
      && (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi)
    if (intersect) inside = !inside
  }
  return inside
}

function polygonContains(lng, lat, rings) {
  if (!Array.isArray(rings) || !rings.length) return false
  if (!ringContains(lng, lat, rings[0])) return false
  for (let i = 1; i < rings.length; i++) {
    if (ringContains(lng, lat, rings[i])) return false
  }
  return true
}

export function geometryContainsPoint(geometry, lat, lng) {
  if (!geometry || !Number.isFinite(lat) || !Number.isFinite(lng)) return false
  if (geometry.type === 'Polygon') return polygonContains(lng, lat, geometry.coordinates)
  if (geometry.type === 'MultiPolygon') {
    return (geometry.coordinates || []).some((rings) => polygonContains(lng, lat, rings))
  }
  return false
}

function smallestFeature(features) {
  return pickParcelFeature(features, null)
}

/**
 * The z16 tile lrid is the current extract. WMS still returns the older
 * extract's lrid for the same lot. Accept that record when the situs matches
 * the tile address or the click sits inside the polygon. Do not take a
 * containing polygon whose situs names a different street.
 */
export function selectDetailsFeature(features, { lrid, lat, lng, tileAddress } = {}) {
  const list = (Array.isArray(features) ? features : []).filter((feature) => feature?.properties)
  if (!list.length) return null
  if (lrid) {
    const exact = list.find((feature) => featureMatchesLrid(feature, lrid))
    if (exact) return exact
  }
  if (tileAddress) {
    const byAddress = list.filter((feature) => addressesMatch(tileAddress, situsOf(feature)))
    if (byAddress.length) return smallestFeature(byAddress)
  }
  const containing = list.filter((feature) => geometryContainsPoint(feature.geometry, lat, lng))
  const compatible = tileAddress
    ? containing.filter((feature) => {
      const situs = situsOf(feature)
      return !String(situs).trim() || addressesMatch(tileAddress, situs)
    })
    : containing
  if (compatible.length) return smallestFeature(compatible)
  if (!lrid && !tileAddress) return smallestFeature(list)
  return null
}

/**
 * Provider owner and mailing keys to drop when the WMS owner is not the
 * tile owner. `ownername` is kept because the caller has already replaced
 * it with the tile owner. `ownertype` is a classification, not a name.
 */
export function isStaleOwnerOrMailKey(key) {
  if (key === 'ownername') return false
  const compact = String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!compact || compact === 'ownertype') return false
  if (compact.startsWith('owner')) return true
  if (compact.startsWith('mail')) return true
  if (compact.startsWith('careof') || compact.startsWith('attn') || compact.startsWith('attention')) return true
  if (compact.startsWith('pstl') || compact.includes('mailing')) return true
  return false
}

/**
 * Remove the previous owner's name list, secondary owners, and mailing
 * fields. Returns the same object when nothing matched, so a clean cache
 * hit does not get rewritten.
 */
export function stripStaleOwnerFields(properties) {
  if (!properties || typeof properties !== 'object') return properties
  const out = { ...properties }
  let changed = false
  for (const key of Object.keys(out)) {
    if (!isStaleOwnerOrMailKey(key)) continue
    delete out[key]
    changed = true
  }
  return changed ? out : properties
}

/**
 * Tile lrid, owner, and value stay authoritative. Lookup-only fields
 * (year built, sqft, sale date, land use) come from the provider.
 * A different owner drops every provider owner and mailing field,
 * including ownerlist, owner2, mail_*, and careof.
 */
export function reconcileProviderRecord(properties, { lrid, tileOwner, tileValue } = {}) {
  if (!properties || typeof properties !== 'object') return null
  const out = { ...properties }
  const providerOwner = out.ownername || out.OWNER_NAME || out.owner || ''
  const stale = Boolean(String(tileOwner || '').trim()) && !ownerNamesMatch(tileOwner, providerOwner)
  if (lrid) out.lrid = lrid
  if (String(tileOwner || '').trim()) out.ownername = String(tileOwner).trim()
  if (tileValue != null && tileValue !== '') out.totalvalue = tileValue
  if (stale) {
    const stripped = stripStaleOwnerFields(out)
    return { properties: stripped, providerStale: true }
  }
  return { properties: out, providerStale: false }
}

export function selectPointFeature(features, lrid) {
  const list = (Array.isArray(features) ? features : []).filter((feature) => feature?.properties)
  if (!list.length) return null
  if (lrid) {
    const exact = list.find((feature) => featureMatchesLrid(feature, lrid))
    if (exact) return exact
  }
  return pickParcelFeature(list, null)
}
