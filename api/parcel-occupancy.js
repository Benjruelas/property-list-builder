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
  consumeMeter,
  sendParcelBudgetDenied,
} from './_lib/parcelUpstreamBudget.js'
import { sendJson } from './_lib/sendJson.js'
import {
  OCCUPANCY_LIMIT_NOTE,
  OCCUPANCY_UNKNOWN_NOTE,
  parcelRecordIsEmpty,
} from './_lib/occupancyFields.js'
import {
  PARCEL_WFS_URL,
  parseGeoJsonFeatureProperties,
  wfsGetFeatureByLridXml,
} from './_lib/parcelWfs.js'
import { refundOccupancyLookup, reserveOccupancyLookup } from './_lib/occupancyLimit.js'

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
}

function occupancyFromProperties(properties) {
  const value = computeOwnerOccupied(properties)
  return value === 'Yes' || value === 'No' ? value : null
}

/**
 * One redacted line. Top-level keys and feature count only, plus the public
 * situs address when the feature actually has one. No token, no owner name,
 * no mailing address.
 */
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
  if (cached?.properties && !parcelRecordIsEmpty(cached.properties)) {
    return sendJson(res, 200, {
      ownerOccupied: occupancyFromProperties(cached.properties),
      limitReached: false,
      cached: true,
      note: '',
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
    upstream = await landRecordsFetch(PARCEL_WFS_URL, {
      apiKey,
      method: 'POST',
      body: wfsGetFeatureByLridXml(lrid),
      contentType: 'application/xml',
    })
  } catch {
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 502, { error: 'Occupancy lookup failed' })
  }

  if (!upstream?.ok) {
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 502, { error: 'Occupancy lookup failed' })
  }

  let text = ''
  try {
    text = await upstream.text()
  } catch {
    text = ''
  }
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!data || data.error) {
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 502, { error: 'Occupancy lookup failed' })
  }

  const raw = parseGeoJsonFeatureProperties(data)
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
