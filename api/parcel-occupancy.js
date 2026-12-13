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
  OCCUPANCY_QUERY_URL,
  occupancyQueryBody,
} from './_lib/occupancyFields.js'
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

function attributesFromQuery(data) {
  const feature = data?.features?.[0]
  if (!feature || typeof feature !== 'object') return null
  const attrs = feature.attributes || feature.properties
  return attrs && typeof attrs === 'object' ? attrs : null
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
  if (cached?.miss || cached?.properties) {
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
    upstream = await landRecordsFetch(OCCUPANCY_QUERY_URL, {
      apiKey,
      method: 'POST',
      body: occupancyQueryBody(lrid),
      contentType: 'application/x-www-form-urlencoded',
    })
  } catch {
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 502, { error: 'Occupancy lookup failed' })
  }

  if (!upstream?.ok) {
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 502, { error: 'Occupancy lookup failed' })
  }

  let data = null
  try {
    data = await upstream.json()
  } catch {
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 502, { error: 'Occupancy lookup failed' })
  }
  if (data?.error) {
    await refundOccupancyLookup({ uid: user.uid })
    return sendJson(res, 502, { error: 'Occupancy lookup failed' })
  }

  const attrs = attributesFromQuery(data) || { lrid }
  const properties = mapProperties(attrs)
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
