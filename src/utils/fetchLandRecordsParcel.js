import { mapProperties, canonicalParcelId } from './parcelPropertyMap'
import { propertiesMatchRequestedLrid, normalizeParcelLookupLrid } from './parcelLookup.js'
import { resolveApiUrl } from './apiBase'

/** Collapse repeat clicks on the same parcel into one in-flight request. */
export const PARCEL_LOOKUP_DEDUPE_MS = 15000

const inflight = new Map()
const recent = new Map()

export const DETAILS_UNAVAILABLE_MESSAGE = 'More details are unavailable right now.'

function lookupKey(lookupLrid, lat, lng) {
  if (lookupLrid) return `lrid:${lookupLrid}`
  return `pt:${Number(lat).toFixed(5)},${Number(lng).toFixed(5)}`
}

export function resetParcelLookupDedupe() {
  inflight.clear()
  recent.clear()
}

/**
 * Fetch full parcel attributes from LandRecords via /api/parcel (WMS/WFS proxy).
 * Call this only when the vector tile does not already fill the click card.
 * Never accept a WMS hit for a different lrid (overlapping school/city polygons).
 */
export async function fetchLandRecordsParcel({ lat, lng, lrid, signal }) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return null
  }
  const lookupLrid = normalizeParcelLookupLrid(lrid)
  const key = lookupKey(lookupLrid, lat, lng)
  const cached = recent.get(key)
  if (cached && Date.now() - cached.at < PARCEL_LOOKUP_DEDUPE_MS) return cached.value
  const pending = inflight.get(key)
  if (pending) return pending

  const run = requestParcel({ lat, lng, lookupLrid, signal })
    .then((value) => {
      recent.set(key, { at: Date.now(), value })
      return value
    })
    .finally(() => {
      if (inflight.get(key) === run) inflight.delete(key)
    })
  inflight.set(key, run)
  return run
}

async function requestParcel({ lat, lng, lookupLrid, signal }) {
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
  if (res.status === 429 || res.status === 503) {
    let data = null
    try { data = await res.json() } catch { data = null }
    if (data?.code === 'parcel_budget') {
      return {
        detailsUnavailable: true,
        message: DETAILS_UNAVAILABLE_MESSAGE,
        retryAfter: data.retryAfter,
      }
    }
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
