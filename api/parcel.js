/**
 * LandRecords parcel attribute lookup (WFS by lrid, then WMS GetFeatureInfo).
 * Vector tiles are a reduced MVT (`parcels`): address + values, no owner.
 * GET WFS with cql_filter looks like SQL to Cloudflare WAF, so we POST Filter XML.
 *
 * Suburban vertex centroids often land in the street (Burleson). WMS
 * GetFeatureInfo samples that exact pixel and returns empty — fall back to a
 * small WFS BBOX and pick the nearest/matching parcel.
 *
 * Successful detail payloads are cached in Redis for 60 days. Auth runs before
 * any cache read so owner fields stay behind the same sign-in gate as live data.
 */

import { enforceIpRateLimit } from './_lib/rateLimit.js'
import { requireAuth } from './_lib/apiAuth.js'
import { landRecordsFetch } from './_lib/landRecordsAuth.js'
import {
  pickParcelFeature,
  pickNearestParcelFeature,
  propertiesMatchRequestedLrid,
  normalizeParcelLookupLrid,
} from './_lib/parcelLookup.js'
import {
  wfsGetFeatureByLridXml,
  wfsGetFeatureByBboxXml,
  parseGeoJsonFeatureProperties,
  parseGeoJsonFeatures,
} from './_lib/parcelWfs.js'
import {
  PARCEL_DETAIL_TTL_SEC,
  isCompleteParcelDetail,
  parcelCacheEnabled,
  parcelDetailCacheKey,
  readParcelCache,
  writeParcelCache,
} from './_lib/parcelCache.js'

const WMS_BASE = 'https://api.landrecords.us/pro/wms'
const WFS_BASE = 'https://api.landrecords.us/pro/wfs'
const WMS_BBOX_DELTA = 0.00015
/** ~50m — enough to reach house lots from a street-center miss. */
const WFS_NEARBY_DELTA = 0.00045
const WFS_NEARBY_COUNT = 40

async function readJson(res) {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

async function fetchWmsFeaturesByPoint(lat, lng, apiKey) {
  const minLat = lat - WMS_BBOX_DELTA
  const maxLat = lat + WMS_BBOX_DELTA
  const minLon = lng - WMS_BBOX_DELTA
  const maxLon = lng + WMS_BBOX_DELTA
  const url = new URL(WMS_BASE)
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

  const res = await landRecordsFetch(url.toString(), { apiKey })
  if (!res.ok) return { status: res.status, features: [] }
  return { status: res.status, features: parseGeoJsonFeatures(await readJson(res)) }
}

async function fetchWfsByLrid(lrid, apiKey) {
  const post = await landRecordsFetch(WFS_BASE, {
    apiKey,
    method: 'POST',
    body: wfsGetFeatureByLridXml(lrid),
    contentType: 'application/xml',
  })
  let data = await readJson(post)
  let properties = parseGeoJsonFeatureProperties(data)
  if (properties) return { status: post.status, properties, via: 'post' }

  const url = new URL(WFS_BASE)
  url.searchParams.set('service', 'WFS')
  url.searchParams.set('version', '2.0.0')
  url.searchParams.set('request', 'GetFeature')
  url.searchParams.set('typeNames', 'pro:parcel_us')
  url.searchParams.set('cql_filter', `lrid='${lrid.replace(/'/g, "''")}'`)
  url.searchParams.set('outputFormat', 'application/json')
  url.searchParams.set('count', '1')

  const get = await landRecordsFetch(url.toString(), { apiKey })
  data = await readJson(get)
  properties = parseGeoJsonFeatureProperties(data)
  return { status: get.status, properties, via: 'get' }
}

async function fetchWfsNearby(lat, lng, apiKey) {
  const south = lat - WFS_NEARBY_DELTA
  const north = lat + WFS_NEARBY_DELTA
  const west = lng - WFS_NEARBY_DELTA
  const east = lng + WFS_NEARBY_DELTA
  const post = await landRecordsFetch(WFS_BASE, {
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
  })
  if (post.ok) {
    const features = parseGeoJsonFeatures(await readJson(post))
    if (features.length) return { status: post.status, features }
  }

  const url = new URL(WFS_BASE)
  url.searchParams.set('service', 'WFS')
  url.searchParams.set('version', '2.0.0')
  url.searchParams.set('request', 'GetFeature')
  url.searchParams.set('typeNames', 'pro:parcel_us')
  url.searchParams.set('bbox', `${west},${south},${east},${north},EPSG:4326`)
  url.searchParams.set('outputFormat', 'application/json')
  url.searchParams.set('count', String(WFS_NEARBY_COUNT))
  const get = await landRecordsFetch(url.toString(), { apiKey })
  const features = get.ok ? parseGeoJsonFeatures(await readJson(get)) : []
  return { status: get.status, features }
}

async function lookupParcelLive({ lat, lng, lrid, apiKey }) {
  let properties = null
  let source = 'wms'
  let wfsStatus = ''
  let wmsStatus = ''

  if (lrid) {
    const wfs = await fetchWfsByLrid(lrid, apiKey)
    wfsStatus = String(wfs.status || '')
    if (wfs.properties) {
      properties = wfs.properties
      source = 'wfs'
    }
  }

  if (!properties) {
    const wms = await fetchWmsFeaturesByPoint(lat, lng, apiKey)
    wmsStatus = String(wms.status || '')
    const wmsFeature = pickParcelFeature(wms.features, lrid)
    properties = wmsFeature?.properties || null
    source = 'wms'
  }

  // Street-gap / outside-polygon centroids: WMS pixel is empty. Sweep nearby
  // parcels via WFS BBOX and pick the matching lrid or nearest small lot.
  if (!properties) {
    const nearby = await fetchWfsNearby(lat, lng, apiKey)
    if (nearby.status) {
      wfsStatus = wfsStatus || String(nearby.status)
    }
    const hit = pickNearestParcelFeature(nearby.features, { lat, lng, lrid })
    if (hit?.properties) {
      properties = hit.properties
      source = 'wfs-nearby'
    }
  }

  if (properties && !propertiesMatchRequestedLrid(properties, lrid)) {
    properties = null
  }

  return { properties, source, wfsStatus, wmsStatus }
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

  const user = await requireAuth(req, res)
  if (!user) return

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

  const cacheKey = parcelDetailCacheKey({ lrid, lat, lng })

  try {
    const cached = await readParcelCache('detail', cacheKey)
    if (cached && isCompleteParcelDetail(cached)) {
      res.setHeader('X-Parcel-Cache', parcelCacheEnabled() ? 'hit' : 'bypass')
      res.setHeader('Cache-Control', 'private, max-age=120')
      return res.status(200).json(cached)
    }

    const live = await lookupParcelLive({ lat, lng, lrid, apiKey })
    if (live.wfsStatus) res.setHeader('X-Parcel-Wfs', live.wfsStatus)
    if (live.wmsStatus) res.setHeader('X-Parcel-Wms', live.wmsStatus)
    res.setHeader('X-Parcel-Cache', parcelCacheEnabled() ? 'miss' : 'bypass')

    if (!live.properties) {
      // Do not cache empty misses — SW/browser would keep clicks stuck on tile-only data.
      res.setHeader('Cache-Control', 'private, no-store')
      return res.status(200).json({ properties: null, source: 'none' })
    }

    const payload = { properties: live.properties, source: live.source }
    if (isCompleteParcelDetail(payload)) {
      await writeParcelCache('detail', cacheKey, payload, PARCEL_DETAIL_TTL_SEC)
      const idKey = parcelDetailCacheKey({ lrid: live.properties.lrid || live.properties.LRID })
      if (idKey && idKey !== cacheKey) {
        await writeParcelCache('detail', idKey, payload, PARCEL_DETAIL_TTL_SEC)
      }
    }

    res.setHeader('Cache-Control', 'private, max-age=120')
    return res.status(200).json(payload)
  } catch (e) {
    console.error('parcel lookup error:', e.message)
    return res.status(502).json({ error: 'parcel lookup failed' })
  }
}
