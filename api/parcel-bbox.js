/**
 * Viewport WFS occupancy lookup for parcel house-number labels.
 * Nationwide vector tiles have situs but not mailing/homestead, so OO icons
 * would stay unknown without this. POST bbox Filter XML (same WAF reason as
 * single-lrid WFS).
 */

import { enforceIpRateLimit, clientIp } from './_lib/rateLimit.js'
import { landRecordsFetch } from './_lib/landRecordsAuth.js'
import {
  wfsGetFeatureByBboxXml,
  parseGeoJsonFeatures,
  occupancyMapFromWfsFeatures,
} from './_lib/parcelWfs.js'
import {
  OCCUPANCY_ZOOM,
  parseTileQuery,
  tilesCoveringBbox,
} from '../shared/parcelGrid.js'
import { applyBboxCache, R2_BBOX_TTL_MS, TRANSIENT_CACHE_CONTROL } from './_lib/parcelCachePolicy.js'
import { getR2Object, putR2Object } from './_lib/r2ObjectCache.js'
import { loadOccupancyChunks } from './_lib/parcelBboxCache.js'
import {
  consumeMeter,
  latchMeterExhausted,
  meterFromProvider,
  sendParcelBudgetDenied,
} from './_lib/parcelUpstreamBudget.js'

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

async function latchQuery429(res) {
  let meter = 'query'
  try {
    const text = await res.text()
    if (text) meter = meterFromProvider(JSON.parse(text)?.meter) || 'query'
  } catch {
    // A non-JSON 429 still exhausts the query meter.
  }
  await latchMeterExhausted(meter)
  const error = new Error('parcel query budget')
  error.budget = {
    allowed: false,
    meter,
    scope: 'monthly',
    status: 503,
    retryAfter: 3600,
  }
  throw error
}

async function fetchWfsByBbox({ south, west, north, east, apiKey, ip }) {
  const post = await landRecordsFetch(WFS_BASE, {
    apiKey,
    method: 'POST',
    body: wfsGetFeatureByBboxXml({ south, west, north, east, count: MAX_COUNT }),
    contentType: 'application/xml',
  })
  if (post.status === 429) await latchQuery429(post)
  if (post.ok) {
    const features = parseGeoJsonFeatures(await readJson(post))
    if (features.length) return { status: post.status, features }
  }

  const again = await consumeMeter('query', { ip })
  if (!again.allowed) {
    const error = new Error('parcel query budget')
    error.budget = again
    throw error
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
  if (get.status === 429) await latchQuery429(get)
  const features = get.ok ? parseGeoJsonFeatures(await readJson(get)) : []
  return { status: get.status, features }
}

function tilesForRequest(query) {
  const parsed = parseTileQuery(query.tiles)
  if (parsed?.length) return parsed
  const west = parseBound(query.west)
  const south = parseBound(query.south)
  const east = parseBound(query.east)
  const north = parseBound(query.north)
  if (![west, south, east, north].every(Number.isFinite) || east <= west || north <= south) {
    return { error: 'tiles or west, south, east, north required' }
  }
  if (east - west > 0.05 || north - south > 0.05) {
    return { error: 'bbox too large' }
  }
  const tiles = tilesCoveringBbox({ west, south, east, north }, OCCUPANCY_ZOOM)
  if (!tiles?.length) return { error: 'bbox too large' }
  return tiles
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

  if (await enforceIpRateLimit(req, res, { name: 'parcel-bbox', limit: 120, windowSec: 60 })) return

  const tiles = tilesForRequest(req.query)
  if (!Array.isArray(tiles)) {
    return res.status(400).json({ error: tiles.error || 'tiles required' })
  }

  const apiKey = process.env.LANDRECORDS_API_KEY
  if (!apiKey) {
    return res.status(500).json({ error: 'LandRecords API not configured' })
  }

  const ip = clientIp(req)
  try {
    const result = await loadOccupancyChunks({
      tiles,
      get: (key) => getR2Object(key, R2_BBOX_TTL_MS),
      put: (key, body) => putR2Object(key, body, 'application/json'),
      allowUpstream: () => consumeMeter('query', { ip }),
      getStale: (key) => getR2Object(key, 0), // 0 keeps an expired R2 chunk; still not a provider call
      fetchChunk: async (_tile, bounds) => {
        const { features } = await fetchWfsByBbox({ ...bounds, apiKey, ip })
        return occupancyMapFromWfsFeatures(features)
      },
    })
    if (result.limited && result.upstream === 0 && result.hits === 0) {
      return sendParcelBudgetDenied(res, {
        retryAfter: result.retryAfter,
        scope: result.scope,
        status: result.status,
      })
    }
    res.setHeader('X-Parcel-Cache', result.upstream === 0 ? 'r2' : 'miss')
    res.setHeader('X-Parcel-Chunks', String(tiles.length))
    applyBboxCache(res)
    return res.status(200).json({ occupancy: result.occupancy })
  } catch (e) {
    if (e?.budget) return sendParcelBudgetDenied(res, e.budget)
    console.error('parcel-bbox error:', e.message)
    res.setHeader('Cache-Control', TRANSIENT_CACHE_CONTROL)
    return res.status(502).json({ error: 'parcel occupancy lookup failed' })
  }
}
