import { mapProperties, canonicalParcelId } from './parcelPropertyMap'
import { propertiesMatchRequestedLrid, normalizeParcelLookupLrid } from './parcelLookup.js'
import { resolveApiUrl } from './apiBase'

/**
 * Fetch full parcel attributes from LandRecords via /api/parcel (WMS/WFS proxy).
 * Nationwide vector tiles often have situs/values but no ownername — still call
 * WFS. Never accept a WMS hit for a different lrid (overlapping school/city polygons).
 */
export async function fetchLandRecordsParcel({ lat, lng, lrid, signal }) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return null
  }
  const lookupLrid = normalizeParcelLookupLrid(lrid)
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
  })
  if (lookupLrid) params.set('lrid', lookupLrid)

  let res
  try {
    // Bypass HTTP + SW stale caches so a prior empty miss around the user
    // cannot stick the popup on address/value-only tile attrs.
    res = await fetch(resolveApiUrl(`/api/parcel?${params}`), {
      signal,
      cache: 'no-store',
    })
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    return null
  }
  if (!res.ok) return null

  const data = await res.json()
  const raw = data?.properties
  if (!raw || typeof raw !== 'object') return null
  if (!propertiesMatchRequestedLrid(raw, lookupLrid)) return null

  const properties = mapProperties(raw)
  const parcelId = canonicalParcelId(raw) || properties.PROP_ID || lookupLrid || ''

  return {
    properties,
    parcelId,
    source: data.source || 'unknown',
    raw,
  }
}
