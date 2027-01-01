import { requireAuth } from './_lib/apiAuth.js'
import { clientIp, enforceIpRateLimit } from './_lib/rateLimit.js'
import { landRecordsFetch } from './_lib/landRecordsAuth.js'
import {
  readParcelLookupCache,
  writeParcelLookupCache,
} from './_lib/parcelLookupCache.js'
import { normalizeParcelLookupLrid } from './_lib/parcelLookup.js'
import { mapProperties } from '../src/utils/parcelPropertyMap.js'
import { computeOwnerOccupied } from '../src/utils/ownerOccupied.js'
import {
  budgetFromUpstream429,
  consumeMeter,
  sendParcelBudgetDenied,
} from './_lib/parcelUpstreamBudget.js'
import {
  OCCUPANCY_LIMIT_NOTE,
  OCCUPANCY_STALE_NOTE,
  OCCUPANCY_UNKNOWN_NOTE,
  ownerNamesMatch,
  parcelRecordIsEmpty,
} from './_lib/occupancyFields.js'
import { parseGeoJsonFeatures } from './_lib/parcelWfs.js'
import { selectPointFeature, wmsGetFeatureInfoUrl } from './_lib/parcelPointLookup.js'
import { refundOccupancyLookup, reserveOccupancyLookup } from './_lib/occupancyLimit.js'

function sendJson(res, status, body) {
  return res.status(status).json(body)
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
}

function occupancyFromProperties(properties) {
  const value = computeOwnerOccupied(properties)
  return value === 'Yes' || value === 'No' ? value : null
}

function tileOwnerName(query) {
  const raw = query?.owner
  return typeof raw === 'string' ? raw.trim() : ''
}

function sendStaleOccupancy(res, cached) {
  return sendJson(res, 200, {
    ownerOccupied: null,
    limitReached: false,
    cached,
    stale: true,
    note: OCCUPANCY_STALE_NOTE,
  })
}

/**
 * One redacted line. Top-level keys and feature count only, plus the public
 * situs address when the feature actually has one. No token, no owner name,
 * no mailing address.
 */
/** Strip keys and tokens, then keep the first 200 characters of a provider body. */
export function redactProviderSnippet(text, apiKey = process.env.LANDRECORDS_API_KEY) {
  let out = String(text || '')
  if (apiKey) out = out.split(apiKey).join('[redacted]')
  out = out
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/([?&](?:token|key|api_key|apikey)=)[^&\s"'<]+/gi, '$1[redacted]')
    .replace(/("(?:token|apiKey|api_key|authorization)"\s*:\s*")[^"]*/gi, '$1[redacted]')
  return out.replace(/\s+/g, ' ').trim().slice(0, 200)
}

function responseContentType(upstream) {
  const headers = upstream?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get('content-type') || ''
  return headers['content-type'] || headers['Content-Type'] || ''
}

/**
 * One line for every provider failure. Status, content-type, and a short
 * redacted body so the next 502 is readable in the Vercel log.
 */
function logProviderFailure(upstream, text) {
  const status = upstream?.status ?? 'none'
  const contentType = responseContentType(upstream)
  console.error(
    `[parcel-occupancy] provider failure status=${status} content-type=${contentType} body=${redactProviderSnippet(text)}`,
  )
}

function logUnusableOccupancyResponse(data) {
  const keys = data && typeof data === 'object' ? Object.keys(data) : []
  const features = Array.isArray(data?.features) ? data.features : []
  const props = features[0]?.properties
  const parceladdr = props && typeof props === 'object'
    ? String(props.parceladdr || props.SITUS_ADDR || '').trim().slice(0, 80)
    : ''
  console.error(
    `[parcel-occupancy] provider response had no situs or owner name keys=${keys.join(',')} featureCount=${features.length} parceladdr=${parceladdr}`,
  )
}

export default async function handler(req, res) {
  setCors(res)
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true })
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })

  const user = await requireAuth(req, res)
  if (!user) return

  if (await enforceIpRateLimit(req, res, { name: 'parcel-occupancy', limit: 120, windowSec: 60 })) return

  const q = req.query || {}
  const lrid = normalizeParcelLookupLrid(q.lrid)
  if (!lrid) return sendJson(res, 400, { error: 'lrid required' })

  const lat = Number(q.lat)
  const lng = Number(q.lng)
  const point = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
  const tileOwner = tileOwnerName(q)

  const cached = await readParcelLookupCache({ lrid, ...(point || {}) })
  if (cached?.miss) {
    return sendJson(res, 200, {
      ownerOccupied: null,
      limitReached: false,
      cached: true,
      note: '',
    })
  }
  // A blank PROP_ID-only row is the failed FeatureServer parse. Treat it as a
  // miss so the next tap can overwrite it. A real details row still hits.
  // A partial details row restored the tile owner and dropped mailing. It is
  // not an occupancy answer, so the tap still does its own lookup.
  if (cached?.scope !== 'partial' && cached?.properties && !parcelRecordIsEmpty(cached.properties)) {
    const cachedOwner = cached.properties.OWNER_NAME || cached.properties.ownername
    // A stored previous owner (the 912 DAVIS row) must not paint a 30-day icon.
    // Do not call the provider again for that row; the caller purges it.
    if (tileOwner && !ownerNamesMatch(tileOwner, cachedOwner)) {
      return sendStaleOccupancy(res, true)
    }
    return sendJson(res, 200, {
      ownerOccupied: occupancyFromProperties(cached.properties),
      limitReached: false,
      cached: true,
      note: '',
    })
  }

  if (!point) {
    return sendJson(res, 200, {
      ownerOccupied: null,
      limitReached: false,
      cached: false,
      note: OCCUPANCY_UNKNOWN_NOTE,
    })
  }

  const reserved = await reserveOccupancyLookup({ uid: user.uid })
  if (!reserved.allowed) {
    return sendJson(res, 200, {
      ownerOccupied: null,
      limitReached: true,
      cached: false,
      note: OCCUPANCY_LIMIT_NOTE,
    })
  }

  const budget = await consumeMeter('details', { ip: clientIp(req) })
  if (!budget.allowed) {
    await refundOccupancyLookup({ uid: user.uid })
    return sendParcelBudgetDenied(res, budget)
  }

  const apiKey = process.env.LANDRECORDS_API_KEY
  if (!apiKey) {
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 500, { error: 'LandRecords API key not configured' })
  }

  let upstream
  try {
    // One GetFeatureInfo. resourceId of the z16 tile lrid returned 200 with
    // features: [] for 912 Linden Dr, and the WFS filter POST is not the
    // call that returns the owner. /api/parcel reaches the owner on this
    // point lookup. A second bbox search is not sent.
    upstream = await landRecordsFetch(wmsGetFeatureInfoUrl(lat, lng), { apiKey })
  } catch (error) {
    logProviderFailure(null, error?.message || 'fetch failed')
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 502, { error: 'Occupancy lookup failed' })
  }

  let text = ''
  try {
    text = await upstream.text()
  } catch {
    text = ''
  }

  if (upstream?.status === 429) {
    logProviderFailure(upstream, text)
    const { budget: quota } = await budgetFromUpstream429(text, 'details')
    await refundOccupancyLookup({ uid: user.uid })
    return sendParcelBudgetDenied(res, quota)
  }

  let data = null
  if (upstream?.ok && text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!upstream?.ok || !data || data.error) {
    logProviderFailure(upstream, text)
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 502, { error: 'Occupancy lookup failed' })
  }

  const feature = selectPointFeature(parseGeoJsonFeatures(data), lrid)
  const raw = feature?.properties || null
  const properties = raw ? mapProperties(raw) : null
  if (!properties || parcelRecordIsEmpty(properties)) {
    logUnusableOccupancyResponse(data)
    return sendJson(res, 200, {
      ownerOccupied: null,
      limitReached: false,
      cached: false,
      note: OCCUPANCY_UNKNOWN_NOTE,
    })
  }

  if (tileOwner && !ownerNamesMatch(tileOwner, properties.OWNER_NAME)) {
    console.error('[parcel-occupancy] provider owner does not match the tile owner; not cached')
    return sendStaleOccupancy(res, false)
  }

  const ownerOccupied = occupancyFromProperties(properties)
  await writeParcelLookupCache({
    lrid,
    ...(point || {}),
    properties,
    source: 'occupancy',
    scope: 'occupancy',
  })

  return sendJson(res, 200, {
    ownerOccupied,
    limitReached: false,
    cached: false,
    note: '',
  })
}
