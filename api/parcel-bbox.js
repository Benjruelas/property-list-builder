/**
 * Occupancy lookup for parcel house-number labels.
 * Nationwide vector tiles have situs but not mailing/homestead, so OO icons
 * would stay unknown without this. POST bbox Filter XML (same WAF reason as
 * single-lrid WFS).
 *
 * Occupancy is tap-only: callers should request the tapped parcel (`lrid`) or a
 * tight bbox around that tap. Successful maps cache in Redis for 30 days.
 * Cache hits do not count against the 50 uncached occupancy lookups / user / day.
 */

import { enforceIpRateLimit } from './_lib/rateLimit.js'
import { requireAuth } from './_lib/apiAuth.js'
import { landRecordsFetch } from './_lib/landRecordsAuth.js'
import {
  wfsGetFeatureByBboxXml,
  wfsGetFeatureByLridXml,
  parseGeoJsonFeatures,
  parseGeoJsonFeatureProperties,
  occupancyMapFromWfsFeatures,
  occupancyFromWfsProperties,
} from './_lib/parcelWfs.js'
import {
  PARCEL_BBOX_TTL_SEC,
  PARCEL_OCCUPANCY_TTL_SEC,
  isCompleteOccupancyMap,
  isCompleteOccupancyRecord,
  occupancyCacheKey,
  parcelBboxCacheKey,
  parcelCacheEnabled,
  readParcelCache,
  writeOccupancyMapCache,
  writeParcelCache,
} from './_lib/parcelCache.js'
import {
  OCCUPANCY_DAILY_CAP,
  occupancyCapReached,
  recordOccupancyMiss,
} from './_lib/parcelOccupancyCap.js'

const WFS_BASE = 'https://api.landrecords.us/pro/wfs'
const MAX_COUNT = 200

function parseBound(v) {
  const n = parseFloat(v)
  return Number.isFinite(n) ? n : NaN
}

async function readJson(res) {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

async function fetchWfsByBbox({ south, west, north, east, apiKey }) {
  const post = await landRecordsFetch(WFS_BASE, {
    apiKey,
    method: 'POST',
    body: wfsGetFeatureByBboxXml({ south, west, north, east, count: MAX_COUNT }),
    contentType: 'application/xml',
  })
  if (post.ok) {
    const features = parseGeoJsonFeatures(await readJson(post))
    if (features.length) return { status: post.status, features, ok: true }
  }

  const url = new URL(WFS_BASE)
  url.searchParams.set('service', 'WFS')
  url.searchParams.set('version', '2.0.0')
  url.searchParams.set('request', 'GetFeature')
  url.searchParams.set('typeNames', 'pro:parcel_us')
  url.searchParams.set('bbox', `${west},${south},${east},${north},EPSG:4326`)
  url.searchParams.set('outputFormat', 'application/json')
  url.searchParams.set('count', String(MAX_COUNT))
  const get = await landRecordsFetch(url.toString(), { apiKey })
  const features = get.ok ? parseGeoJsonFeatures(await readJson(get)) : []
  return { status: get.status, features, ok: get.ok }
}

function upstreamOk(status) {
  const code = Number(status)
  return Number.isFinite(code) && code >= 200 && code < 300
}

async function fetchWfsByLrid(lrid, apiKey) {
  const post = await landRecordsFetch(WFS_BASE, {
    apiKey,
    method: 'POST',
    body: wfsGetFeatureByLridXml(lrid),
    contentType: 'application/xml',
  })
  const postProperties = parseGeoJsonFeatureProperties(await readJson(post))
  if (postProperties) return { status: post.status, properties: postProperties, ok: true }

  // LandRecords sometimes 405s WFS POST. Parcel detail already retries GET.
  const url = new URL(WFS_BASE)
  url.searchParams.set('service', 'WFS')
  url.searchParams.set('version', '2.0.0')
  url.searchParams.set('request', 'GetFeature')
  url.searchParams.set('typeNames', 'pro:parcel_us')
  url.searchParams.set('cql_filter', `lrid='${lrid.replace(/'/g, "''")}'`)
  url.searchParams.set('outputFormat', 'application/json')
  url.searchParams.set('count', '1')

  const get = await landRecordsFetch(url.toString(), { apiKey })
  const properties = parseGeoJsonFeatureProperties(await readJson(get))
  return {
    status: get.status,
    properties,
    ok: upstreamOk(get.status),
  }
}

function occupancyPayloadFromProperties(properties) {
  const occ = occupancyFromWfsProperties(properties)
  if (!occ) return null
  return {
    occupancy: {
      [occ.lrid]: {
        owneraddr: occ.owneraddr,
        homestead_exemption: occ.homestead_exemption,
      },
    },
  }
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

  if (await enforceIpRateLimit(req, res, { name: 'parcel-bbox', limit: 400, windowSec: 60 })) return

  const user = await requireAuth(req, res)
  if (!user) return

  const lrid = typeof req.query.lrid === 'string' ? req.query.lrid.trim() : ''
  const west = parseBound(req.query.west)
  const south = parseBound(req.query.south)
  const east = parseBound(req.query.east)
  const north = parseBound(req.query.north)
  const z = parseBound(req.query.z)
  const hasBbox = [west, south, east, north].every(Number.isFinite) && east > west && north > south

  if (!lrid && !hasBbox) {
    return res.status(400).json({ error: 'lrid or west, south, east, north required' })
  }
  if (hasBbox && (east - west > 0.2 || north - south > 0.2)) {
    return res.status(400).json({ error: 'bbox too large' })
  }

  const apiKey = process.env.LANDRECORDS_API_KEY
  if (!apiKey) {
    return res.status(500).json({ error: 'LandRecords API not configured' })
  }

  const cacheKind = lrid && !hasBbox ? 'occupancy' : 'bbox'
  const cacheKey = cacheKind === 'occupancy'
    ? occupancyCacheKey(lrid)
    : parcelBboxCacheKey({ west, south, east, north, z })

  try {
    if (cacheKind === 'occupancy') {
      const cachedOcc = await readParcelCache('occupancy', cacheKey)
      if (cachedOcc && isCompleteOccupancyRecord(cachedOcc)) {
        res.setHeader('X-Parcel-Cache', parcelCacheEnabled() ? 'hit' : 'bypass')
        res.setHeader('Cache-Control', 'private, max-age=60')
        return res.status(200).json({
          occupancy: {
            [lrid]: {
              owneraddr: cachedOcc.owneraddr || '',
              homestead_exemption: cachedOcc.homestead_exemption || '',
            },
          },
        })
      }
    } else {
      const cached = await readParcelCache('bbox', cacheKey)
      if (cached && isCompleteOccupancyMap(cached.occupancy)) {
        res.setHeader('X-Parcel-Cache', parcelCacheEnabled() ? 'hit' : 'bypass')
        res.setHeader('Cache-Control', 'private, max-age=60')
        return res.status(200).json({ occupancy: cached.occupancy })
      }
    }

    if (await occupancyCapReached(user.uid)) {
      res.setHeader('Cache-Control', 'private, no-store')
      return res.status(429).json({
        error: 'Occupancy lookup daily limit reached',
        code: 'OCCUPANCY_DAILY_CAP',
        limit: OCCUPANCY_DAILY_CAP,
      })
    }

    let status = ''
    let payload = null
    let upstreamSucceeded = false

    if (lrid && !hasBbox) {
      const live = await fetchWfsByLrid(lrid, apiKey)
      status = String(live.status || '')
      upstreamSucceeded = Boolean(live.ok)
      payload = occupancyPayloadFromProperties(live.properties)
    } else {
      const live = await fetchWfsByBbox({ south, west, north, east, apiKey })
      status = String(live.status || '')
      upstreamSucceeded = Boolean(live.ok)
      payload = { occupancy: occupancyMapFromWfsFeatures(live.features) }
    }

    res.setHeader('X-Parcel-Wfs', status)
    res.setHeader('X-Parcel-Cache', parcelCacheEnabled() ? 'miss' : 'bypass')

    const complete = cacheKind === 'occupancy'
      ? isCompleteOccupancyRecord(payload?.occupancy?.[lrid] || payload?.occupancy?.[Object.keys(payload?.occupancy || {})[0]])
      : isCompleteOccupancyMap(payload?.occupancy)

    // Failed provider calls (405/429/5xx) and empty bodies are not cached and
    // do not consume the 50/day occupancy cap. Cache hits never reach here.
    if (!upstreamSucceeded || !complete) {
      res.setHeader('Cache-Control', 'private, no-store')
      return res.status(200).json({ occupancy: payload?.occupancy || {} })
    }

    await recordOccupancyMiss(user.uid)

    if (cacheKind === 'occupancy') {
      const record = payload.occupancy[lrid] || Object.values(payload.occupancy)[0]
      await writeParcelCache('occupancy', cacheKey, record, PARCEL_OCCUPANCY_TTL_SEC)
    } else {
      await writeParcelCache('bbox', cacheKey, payload, PARCEL_BBOX_TTL_SEC)
      await writeOccupancyMapCache(payload.occupancy)
    }

    res.setHeader('Cache-Control', 'private, max-age=60')
    return res.status(200).json({ occupancy: payload.occupancy })
  } catch (e) {
    console.error('parcel-bbox error:', e.message)
    return res.status(502).json({ error: 'parcel occupancy lookup failed' })
  }
}
