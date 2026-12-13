/**
 * LandRecords parcel attribute lookup.
 *
 * One WMS GetFeatureInfo (PARCEL_DETAILS). The WFS lrid POST is not used:
 * Landstats answers it with 405, and the current z16 tile lrid is not the id
 * that WFS/WMS store. A street-gap miss (no features at the point) then uses
 * one WFS BBOX, which is the query meter. That is the second call.
 *
 * The tile lrid, owner, and value stay authoritative. A same-address or
 * point-containing record from the older extract is returned as lookup-only
 * fields. When its owner differs, owner and mailing fields (ownerlist,
 * owner2, mail_*, careof, and the mailing address) are dropped and the row
 * is cached as a partial hit, not a miss.
 *
 * R2 (or Redis when R2 is unset) caches a hit by lrid and by rounded lat/lon
 * for 30 days. An empty lookup is cached the same way for about an hour.
 * Either hit does not call the provider.
 */

import { enforceIpRateLimit } from './_lib/rateLimit.js'
import { landRecordsFetch } from './_lib/landRecordsAuth.js'
import {
  budgetFromUpstream429,
  consumeMeter,
  sendParcelBudgetDenied,
} from './_lib/parcelUpstreamBudget.js'
import {
  readParcelLookupCache,
  writeParcelLookupCache,
  writeParcelLookupMiss,
} from './_lib/parcelLookupCache.js'
import { normalizeParcelLookupLrid } from './_lib/parcelLookup.js'
import {
  PARCEL_WFS_URL,
  wfsGetFeatureByBboxXml,
  parseGeoJsonFeatures,
} from './_lib/parcelWfs.js'
import {
  reconcileProviderRecord,
  selectDetailsFeature,
  stripStaleOwnerFields,
  wmsGetFeatureInfoUrl,
} from './_lib/parcelPointLookup.js'

const WFS_BASE = PARCEL_WFS_URL
/** ~50m — enough to reach house lots from a street-center miss. */
const WFS_NEARBY_DELTA = 0.00045
const WFS_NEARBY_COUNT = 40

function budgetError(budget) {
  const error = new Error('parcel lookup budget')
  error.budget = budget
  return error
}

function redactProviderSnippet(text, apiKey = process.env.LANDRECORDS_API_KEY) {
  let out = String(text || '')
  if (apiKey) out = out.split(apiKey).join('[redacted]')
  out = out
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/([?&](?:token|key|api_key|apikey)=)[^&\s"'<]+/gi, '$1[redacted]')
    .replace(/("(?:token|apiKey|api_key|authorization)"\s*:\s*")[^"]*/gi, '$1[redacted]')
  return out.replace(/\s+/g, ' ').trim().slice(0, 200)
}

function logProviderFailure(status, text) {
  console.error(`[parcel] provider failure status=${status} body=${redactProviderSnippet(text)}`)
}

async function noteUpstream429(res, meter) {
  let text = ''
  try {
    text = await res.text()
  } catch {
    text = ''
  }
  logProviderFailure(429, text)
  const { budget } = await budgetFromUpstream429(text, meter)
  throw budgetError(budget)
}

async function providerFetch(url, options, meter) {
  const gate = await consumeMeter(meter)
  if (!gate.allowed) throw budgetError(gate)
  const res = await landRecordsFetch(url, options)
  if (res.status === 429) await noteUpstream429(res, meter)
  return res
}

async function fetchWmsFeaturesByPoint(lat, lng, apiKey) {
  const res = await providerFetch(wmsGetFeatureInfoUrl(lat, lng), { apiKey }, 'details')
  const text = await res.text().catch(() => '')
  if (!res.ok) {
    logProviderFailure(res.status, text)
    return { status: res.status, features: [] }
  }
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  return { status: res.status, features: parseGeoJsonFeatures(data) }
}

/** One query-meter call when the point lookup returned no features. */
async function fetchWfsNearby(lat, lng, apiKey) {
  const south = lat - WFS_NEARBY_DELTA
  const north = lat + WFS_NEARBY_DELTA
  const west = lng - WFS_NEARBY_DELTA
  const east = lng + WFS_NEARBY_DELTA
  const post = await providerFetch(WFS_BASE, {
    apiKey,
    method: 'POST',
    body: wfsGetFeatureByBboxXml({
      south,
      west,
      north,
      east,
      count: WFS_NEARBY_COUNT,
    }),
    contentType: 'application/xml',
  }, 'query')
  const text = await post.text().catch(() => '')
  if (!post.ok) {
    logProviderFailure(post.status, text)
    return { status: post.status, features: [] }
  }
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  return { status: post.status, features: parseGeoJsonFeatures(data) }
}

function queryText(query, key) {
  const raw = query?.[key]
  return typeof raw === 'string' ? raw.trim() : ''
}

function tileMarketValue(raw) {
  if (raw == null || raw === '') return null
  const n = Number(String(raw).replace(/[$,]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    return res.status(200).end()
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  if (await enforceIpRateLimit(req, res, { name: 'parcel', limit: 2000, windowSec: 60 })) return

  const lat = parseFloat(req.query.lat)
  const lng = parseFloat(req.query.lng)
  const rawLrid = typeof req.query.lrid === 'string' ? req.query.lrid.trim() : ''
  // Tax parcelids must not be treated as WFS lrids — that returns empty and
  // blocks WMS point lookup via strict id matching.
  const lrid = normalizeParcelLookupLrid(rawLrid)

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'lat and lng are required' })
  }

  const apiKey = process.env.LANDRECORDS_API_KEY
  if (!apiKey) {
    return res.status(500).json({ error: 'LandRecords API not configured' })
  }

  const tileAddress = queryText(req.query, 'address')
  const tileOwner = queryText(req.query, 'owner')
  const tileValue = tileMarketValue(queryText(req.query, 'value'))

  try {
    const cached = await readParcelLookupCache({ lrid, lat, lng })
    // A negative row from the lrid-mismatch bug must not block a details
    // open that can now match the same lot by address.
    if (cached?.miss && !tileAddress) {
      res.setHeader('X-Parcel-Cache', 'negative')
      res.setHeader('Cache-Control', 'private, max-age=60')
      return res.status(200).json({ properties: null, source: 'negative' })
    }
    // An occupancy-only record is situs + mailing, not a full details hit.
    if (cached?.properties && cached.scope !== 'occupancy' && !cached?.miss) {
      let properties = cached.properties
      if (cached.providerStale === true) {
        const stripped = stripStaleOwnerFields(properties)
        if (stripped !== properties) {
          properties = stripped
          await writeParcelLookupCache({
            lrid: lrid || properties.lrid,
            lat,
            lng,
            properties,
            source: cached.source,
            scope: 'partial',
            providerStale: true,
          })
        }
      }
      res.setHeader('X-Parcel-Cache', 'hit')
      res.setHeader('Cache-Control', 'private, max-age=120')
      return res.status(200).json({
        properties,
        source: 'cache',
        providerStale: cached.providerStale === true,
      })
    }

    const wms = await fetchWmsFeaturesByPoint(lat, lng, apiKey)
    const wmsStatus = String(wms.status || '')
    let feature = selectDetailsFeature(wms.features, { lrid, lat, lng, tileAddress })
    let source = 'wms'
    let wfsStatus = ''

    // Street-gap centroids: the point lookup has no features. One bbox call.
    if (!wms.features.length && !feature) {
      const nearby = await fetchWfsNearby(lat, lng, apiKey)
      wfsStatus = String(nearby.status || '')
      feature = selectDetailsFeature(nearby.features, { lrid, lat, lng, tileAddress })
      if (feature) source = 'wfs-nearby'
    }

    const reconciled = feature
      ? reconcileProviderRecord(feature.properties, { lrid, tileOwner, tileValue })
      : null
    const properties = reconciled?.properties || null

    if (wfsStatus) res.setHeader('X-Parcel-Wfs', wfsStatus)
    if (wmsStatus) res.setHeader('X-Parcel-Wms', wmsStatus)

    if (!properties) {
      await writeParcelLookupMiss({ lrid, lat, lng })
      res.setHeader('X-Parcel-Cache', 'negative')
      res.setHeader('Cache-Control', 'private, max-age=60')
      return res.status(200).json({ properties: null, source: 'none' })
    }

    await writeParcelLookupCache({
      lrid: lrid || properties.lrid,
      lat,
      lng,
      properties,
      source,
      scope: reconciled.providerStale ? 'partial' : undefined,
      providerStale: reconciled.providerStale,
    })
    res.setHeader('X-Parcel-Cache', 'miss')
    res.setHeader('Cache-Control', 'private, max-age=120')
    return res.status(200).json({
      properties,
      source,
      providerStale: reconciled.providerStale === true,
    })
  } catch (e) {
    if (e?.budget) return sendParcelBudgetDenied(res, e.budget)
    console.error('parcel lookup error:', e.message)
    return res.status(502).json({ error: 'parcel lookup failed' })
  }
}
