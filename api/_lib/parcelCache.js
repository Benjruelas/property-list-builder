/**
 * Shared server-side cache for paid LandRecords parcel lookups.
 *
 * Redis/Vercel KV is the store: payloads are small JSON (one parcel or one
 * occupancy bbox), and KV already backs rate limits. R2 stays reserved for
 * 90-day binary parcel tiles.
 *
 * TTLs
 *   parcel detail  60 days — assessor owner/situs/value fields change slowly
 *   occupancy      30 days — mailing/homestead can change after a sale
 *   parcel bbox    30 days — viewport occupancy maps use the occupancy TTL
 *
 * Kill switch: PARCEL_CACHE_ENABLED defaults on. Set 0 / false / off to bypass.
 * Errors, empty bodies, and partial records are never stored.
 */

import { kv, kvAvailable } from './kvBootstrap.js'

export const PARCEL_DETAIL_TTL_SEC = 60 * 24 * 60 * 60
export const PARCEL_OCCUPANCY_TTL_SEC = 30 * 24 * 60 * 60
export const PARCEL_BBOX_TTL_SEC = PARCEL_OCCUPANCY_TTL_SEC

const KEY_PREFIX = 'parcel-cache:v1'
const memory = new Map()
const counters = {
  hit: { detail: 0, bbox: 0, occupancy: 0 },
  miss: { detail: 0, bbox: 0, occupancy: 0 },
  bypass: { detail: 0, bbox: 0, occupancy: 0 },
}

function envFlagOn(name, defaultOn = true) {
  const v = process.env[name]
  if (v === undefined || v === '') return defaultOn
  return !(v === '0' || v === 'false' || v === 'off')
}

export function parcelCacheEnabled() {
  return envFlagOn('PARCEL_CACHE_ENABLED', true)
}

export function normalizeParcelCacheId(id) {
  return String(id || '').trim().toLowerCase()
}

export function roundCacheCoord(n, digits = 5) {
  const x = Number(n)
  if (!Number.isFinite(x)) return ''
  const f = 10 ** digits
  return (Math.round(x * f) / f).toFixed(digits)
}

export function parcelDetailCacheKey({ lrid, lat, lng } = {}) {
  const id = normalizeParcelCacheId(lrid)
  if (id) return `${KEY_PREFIX}:detail:id:${id}`
  const la = roundCacheCoord(lat)
  const ln = roundCacheCoord(lng)
  if (!la || !ln) return ''
  return `${KEY_PREFIX}:detail:pt:${la}:${ln}`
}

export function parcelBboxCacheKey({ west, south, east, north, z } = {}) {
  const zoom = Number.isFinite(Number(z)) ? String(Math.round(Number(z))) : 'na'
  return [
    KEY_PREFIX,
    'bbox',
    zoom,
    roundCacheCoord(west, 4),
    roundCacheCoord(south, 4),
    roundCacheCoord(east, 4),
    roundCacheCoord(north, 4),
  ].join(':')
}

export function occupancyCacheKey(lrid) {
  const id = normalizeParcelCacheId(lrid)
  return id ? `${KEY_PREFIX}:occupancy:${id}` : ''
}

export function isCompleteParcelDetail(payload) {
  const properties = payload?.properties
  if (!properties || typeof properties !== 'object') return false
  const lrid = String(properties.lrid || properties.LRID || properties.parcelid || '').trim()
  if (!lrid) return false
  const fields = [
    properties.parceladdr,
    properties.ownername,
    properties.owneraddr,
    properties.parcelid,
    properties.totalvalue,
  ]
  return fields.some((v) => v != null && String(v).trim() !== '')
}

export function isCompleteOccupancyRecord(value) {
  if (!value || typeof value !== 'object') return false
  const owneraddr = value.owneraddr == null ? '' : String(value.owneraddr).trim()
  const homestead = value.homestead_exemption == null ? '' : String(value.homestead_exemption).trim()
  return Boolean(owneraddr || homestead)
}

export function isCompleteOccupancyMap(occupancy) {
  if (!occupancy || typeof occupancy !== 'object' || Array.isArray(occupancy)) return false
  const entries = Object.entries(occupancy)
  if (!entries.length) return false
  return entries.every(([lrid, value]) => normalizeParcelCacheId(lrid) && isCompleteOccupancyRecord(value))
}

function parseStored(raw) {
  if (raw == null) return null
  if (typeof raw === 'object') return raw
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function memoryGet(key) {
  const entry = memory.get(key)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    memory.delete(key)
    return null
  }
  return entry.value
}

function memorySet(key, value, ttlSec) {
  memory.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 })
}

async function kvGet(key) {
  if (!kvAvailable || !kv || typeof kv.get !== 'function') return memoryGet(key)
  try {
    const raw = await kv.get(key)
    const parsed = parseStored(raw)
    if (parsed != null) return parsed
  } catch (err) {
    console.warn('[parcel-cache] kv get failed:', err?.message || err)
  }
  return memoryGet(key)
}

async function kvSet(key, value, ttlSec) {
  memorySet(key, value, ttlSec)
  if (!kvAvailable || !kv || typeof kv.set !== 'function') return
  const payload = JSON.stringify(value)
  try {
    if (typeof kv.connect === 'function' && typeof kv.hIncrBy === 'function') {
      await kv.set(key, payload, { EX: ttlSec })
    } else {
      await kv.set(key, payload, { ex: ttlSec })
    }
  } catch (err) {
    try {
      await kv.set(key, payload)
      if (typeof kv.expire === 'function') await kv.expire(key, ttlSec)
    } catch (err2) {
      console.warn('[parcel-cache] kv set failed:', err2?.message || err?.message || err2)
    }
  }
}

async function bumpCounter(kind, result) {
  if (!counters[result] || counters[result][kind] == null) return
  counters[result][kind] += 1
  const key = `parcel-cache:count:${result}:${kind}`
  if (kvAvailable && kv && typeof kv.incr === 'function') {
    try {
      await kv.incr(key)
    } catch {
      // Local counters still recorded.
    }
  }
  console.info(`[parcel-cache] ${result} kind=${kind}`)
}

export function parcelCacheCounters() {
  return {
    hit: { ...counters.hit },
    miss: { ...counters.miss },
    bypass: { ...counters.bypass },
  }
}

export function resetParcelCacheForTests() {
  memory.clear()
  for (const result of Object.keys(counters)) {
    for (const kind of Object.keys(counters[result])) counters[result][kind] = 0
  }
}

export async function readParcelCache(kind, key) {
  if (!parcelCacheEnabled()) {
    await bumpCounter(kind, 'bypass')
    return null
  }
  if (!key) {
    await bumpCounter(kind, 'miss')
    return null
  }
  const stored = await kvGet(key)
  if (stored && stored.payload != null) {
    await bumpCounter(kind, 'hit')
    return stored.payload
  }
  await bumpCounter(kind, 'miss')
  return null
}

export async function writeParcelCache(kind, key, payload, ttlSec) {
  if (!parcelCacheEnabled() || !key || payload == null) return false
  if (kind === 'detail' && !isCompleteParcelDetail(payload)) return false
  if (kind === 'bbox' && !isCompleteOccupancyMap(payload?.occupancy)) return false
  if (kind === 'occupancy' && !isCompleteOccupancyRecord(payload)) return false
  await kvSet(key, { storedAt: Date.now(), payload }, ttlSec)
  return true
}

export async function writeOccupancyMapCache(occupancy) {
  if (!isCompleteOccupancyMap(occupancy)) return
  for (const [lrid, value] of Object.entries(occupancy)) {
    const key = occupancyCacheKey(lrid)
    if (!key) continue
    await writeParcelCache('occupancy', key, {
      owneraddr: value.owneraddr == null ? '' : String(value.owneraddr),
      homestead_exemption: value.homestead_exemption == null ? '' : String(value.homestead_exemption),
    }, PARCEL_OCCUPANCY_TTL_SEC)
  }
}
