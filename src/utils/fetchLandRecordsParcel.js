import { mapProperties, canonicalParcelId } from './parcelPropertyMap'
import { propertiesMatchRequestedLrid, normalizeParcelLookupLrid } from './parcelLookup.js'
import { resolveApiUrl } from './apiBase'

/** Collapse repeat clicks on the same parcel into one in-flight request. */
export const PARCEL_LOOKUP_DEDUPE_MS = 15000

const inflight = new Map()
const recent = new Map()

export const DETAILS_UNAVAILABLE_MESSAGE = 'More details are unavailable right now.'
export const ADDITIONAL_RECORDS_UNAVAILABLE = 'Additional records unavailable for this parcel'

function lookupKey(lookupLrid, lat, lng) {
  if (lookupLrid) return `lrid:${lookupLrid}`
  return `pt:${Number(lat).toFixed(5)},${Number(lng).toFixed(5)}`
}

export function resetParcelLookupDedupe() {
  inflight.clear()
  recent.clear()
}

/**
 * Fetch full parcel attributes from LandRecords via /api/parcel.
 * More Details calls this. A tap does not, unless the tile cannot fill the card.
 * The server keeps the tile lrid when the point record is the same lot.
 */
export async function fetchLandRecordsParcel({ lat, lng, lrid, address, owner, value, signal }) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return null
  }
  const lookupLrid = normalizeParcelLookupLrid(lrid)
  const key = lookupKey(lookupLrid, lat, lng)
  const cached = recent.get(key)
  if (cached && Date.now() - cached.at < PARCEL_LOOKUP_DEDUPE_MS) return cached.value
  const pending = inflight.get(key)
  if (pending) return pending

  const run = requestParcel({ lat, lng, lookupLrid, address, owner, value, signal })
    .then((result) => {
      recent.set(key, { at: Date.now(), value: result })
      return result
    })
    .finally(() => {
      if (inflight.get(key) === run) inflight.delete(key)
    })
  inflight.set(key, run)
  return run
}

async function requestParcel({ lat, lng, lookupLrid, address, owner, value, signal }) {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
  })
  if (lookupLrid) params.set('lrid', lookupLrid)
  if (address) params.set('address', String(address))
  if (owner) params.set('owner', String(owner))
  if (value != null && value !== '') params.set('value', String(value))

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
  if (!raw || typeof raw !== 'object' || !propertiesMatchRequestedLrid(raw, lookupLrid)) {
    return {
      properties: null,
      additionalRecordsUnavailable: true,
      message: ADDITIONAL_RECORDS_UNAVAILABLE,
      source: data?.source || 'none',
    }
  }

  const properties = mapProperties(raw)
  const parcelId = canonicalParcelId(raw) || properties.PROP_ID || lookupLrid || ''

  return {
    properties,
    parcelId,
    source: data.source || 'unknown',
    providerStale: data.providerStale === true,
    raw,
  }
}
