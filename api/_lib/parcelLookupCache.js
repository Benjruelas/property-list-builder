import { kv, kvAvailable } from './kvBootstrap.js'
import { getR2Object, putR2Object } from './r2ObjectCache.js'

/** Parcel attributes move slowly. A hit must not call Landstats. */
export const PARCEL_LOOKUP_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const PARCEL_LOOKUP_TTL_SEC = 30 * 24 * 60 * 60
/** An empty lookup stays empty briefly, then a click may try again. */
export const PARCEL_LOOKUP_NEGATIVE_TTL_MS = 60 * 60 * 1000
export const PARCEL_LOOKUP_NEGATIVE_TTL_SEC = 60 * 60
/**
 * Bump when the tile dataset changes so cached attributes from an older
 * extract are not reused. v2 matches the z16-only tiles (TILE_CACHE_VERSION v5).
 */
export const PARCEL_LOOKUP_DATA_VERSION = 'v2'

function r2Configured() {
  return Boolean(
    process.env.R2_ACCOUNT_ID
    && process.env.R2_ACCESS_KEY_ID
    && process.env.R2_SECRET_ACCESS_KEY
    && process.env.R2_BUCKET_NAME,
  )
}

export function roundCoord(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return n.toFixed(5)
}

export function lridCacheKey(lrid) {
  const id = String(lrid || '').trim().toLowerCase()
  if (!id) return null
  return `parcels/lookup/${PARCEL_LOOKUP_DATA_VERSION}/lrid/${id}.json`
}

export function pointCacheKey(lat, lng) {
  const rlat = roundCoord(lat)
  const rlng = roundCoord(lng)
  if (rlat == null || rlng == null) return null
  return `parcels/lookup/${PARCEL_LOOKUP_DATA_VERSION}/pt/${rlat}/${rlng}.json`
}

function decode(raw) {
  if (raw == null) return null
  try {
    const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object') return null
    if (parsed.miss === true) {
      const expires = Number(parsed.expiresAt)
      if (!Number.isFinite(expires) || expires <= Date.now()) return null
      return { miss: true, source: 'negative' }
    }
    if (!parsed.properties) return null
    const hit = {
      properties: parsed.properties,
      source: parsed.source || 'cache',
      scope: parsed.scope === 'occupancy'
        ? 'occupancy'
        : parsed.scope === 'partial'
          ? 'partial'
          : 'full',
    }
    if (parsed.providerStale === true) hit.providerStale = true
    return hit
  } catch {
    return null
  }
}

async function readRedis(key) {
  if (!kvAvailable || !kv || typeof kv.get !== 'function') return null
  try {
    return decode(await kv.get(key))
  } catch {
    return null
  }
}

async function writeRedis(key, payload, ttlSec = PARCEL_LOOKUP_TTL_SEC) {
  if (!kvAvailable || !kv || typeof kv.set !== 'function') return
  const seconds = ttlSec
  const options = kv && typeof kv.connect === 'function' && typeof kv.hIncrBy === 'function'
    ? { EX: seconds }
    : { ex: seconds }
  try {
    await kv.set(key, JSON.stringify(payload), options)
  } catch {
    // A missed cache write still returns the live record.
  }
}

async function readKey(key) {
  if (!key) return null
  if (r2Configured()) {
    try {
      const body = await getR2Object(key, PARCEL_LOOKUP_TTL_MS)
      const hit = decode(body)
      if (hit) return hit
    } catch {
      // Fall through to Redis. A cache outage must not become a provider call
      // storm by itself; the caller still has the budget gate.
    }
  }
  return readRedis(key)
}

/**
 * Read a cached attribute record. lrid is preferred. Point lookups use
 * coordinates rounded to 5 decimal places (~1 m).
 */
export async function readParcelLookupCache({ lrid, lat, lng } = {}) {
  const byId = await readKey(lridCacheKey(lrid))
  if (byId) return byId
  return readKey(pointCacheKey(lat, lng))
}

/** Store properties only. Geometry stays out of Redis. */
export async function writeParcelLookupCache({ lrid, lat, lng, properties, source, scope, providerStale } = {}) {
  if (!properties || typeof properties !== 'object') return
  const payload = { properties, source: source || 'lookup' }
  if (scope === 'occupancy' || scope === 'partial') payload.scope = scope
  if (providerStale) payload.providerStale = true
  const keys = [lridCacheKey(lrid), pointCacheKey(lat, lng)].filter(Boolean)
  if (!keys.length) return
  if (r2Configured()) {
    await Promise.all(keys.map((key) => (
      putR2Object(key, JSON.stringify(payload), 'application/json').catch(() => {})
    )))
    return
  }
  await Promise.all(keys.map((key) => writeRedis(key, payload)))
}

/**
 * Remember that this lrid and point returned no parcel. The next click
 * within about an hour does not spend details or search requests.
 */
export async function writeParcelLookupMiss({ lrid, lat, lng } = {}) {
  const payload = {
    miss: true,
    expiresAt: Date.now() + PARCEL_LOOKUP_NEGATIVE_TTL_MS,
  }
  const keys = [lridCacheKey(lrid), pointCacheKey(lat, lng)].filter(Boolean)
  if (!keys.length) return
  if (r2Configured()) {
    await Promise.all(keys.map((key) => (
      putR2Object(key, JSON.stringify(payload), 'application/json').catch(() => {})
    )))
    return
  }
  await Promise.all(keys.map((key) => writeRedis(key, payload, PARCEL_LOOKUP_NEGATIVE_TTL_SEC)))
}
