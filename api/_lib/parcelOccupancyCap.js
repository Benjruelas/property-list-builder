/**
 * Occupancy lookups are tap-only and capped at 50 uncached lookups per user
 * per UTC day. Cache hits never increment this counter.
 */

import { kv, kvAvailable } from './kvBootstrap.js'

export const OCCUPANCY_DAILY_CAP = 50
const WINDOW_SEC = 86400
const memory = new Map()

function utcDayStamp(now = new Date()) {
  return now.toISOString().slice(0, 10)
}

function capKey(uid, day = utcDayStamp()) {
  return `parcel-cache:occupancy-cap:${uid}:${day}`
}

function memoryCount(key) {
  const entry = memory.get(key)
  if (!entry || entry.reset <= Date.now()) return 0
  return entry.count
}

function memoryIncr(key) {
  const now = Date.now()
  const entry = memory.get(key)
  if (!entry || entry.reset <= now) {
    memory.set(key, { count: 1, reset: now + WINDOW_SEC * 1000 })
    return 1
  }
  entry.count += 1
  return entry.count
}

export function resetOccupancyCapForTests() {
  memory.clear()
}

export async function readOccupancyMissCount(uid) {
  if (!uid) return 0
  const key = capKey(uid)
  if (kvAvailable && kv && typeof kv.get === 'function') {
    try {
      const raw = await kv.get(key)
      const n = Number(raw)
      if (Number.isFinite(n) && n > 0) return n
    } catch (err) {
      console.warn('[parcel-cache] occupancy cap read failed:', err?.message || err)
    }
  }
  return memoryCount(key)
}

export async function occupancyCapReached(uid) {
  const count = await readOccupancyMissCount(uid)
  return count >= OCCUPANCY_DAILY_CAP
}

/** Count one uncached occupancy miss. Returns the new count. */
export async function recordOccupancyMiss(uid) {
  if (!uid) return 0
  const key = capKey(uid)
  memoryIncr(key)
  if (kvAvailable && kv && typeof kv.incr === 'function') {
    try {
      const count = await kv.incr(key)
      if (count === 1 && typeof kv.expire === 'function') {
        await kv.expire(key, WINDOW_SEC)
      }
      return count
    } catch (err) {
      console.warn('[parcel-cache] occupancy cap incr failed:', err?.message || err)
    }
  }
  return memoryCount(key)
}
