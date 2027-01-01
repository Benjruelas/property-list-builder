import { kv, kvAvailable } from './kvBootstrap.js'

/** New (uncached) occupancy lookups per user per Chicago day. */
export const DEFAULT_OCCUPANCY_DAILY_LIMIT = 50
/** Redis key lifetime. The key also includes the Chicago date, so a new day is a new counter. */
export const OCCUPANCY_COUNTER_TTL_SEC = 48 * 60 * 60

const memory = new Map()

export function resetOccupancyLimitState() {
  memory.clear()
}

export function occupancyDailyLimit() {
  const raw = process.env.OCCUPANCY_DAILY_LIMIT
  if (raw == null || String(raw).trim() === '') return DEFAULT_OCCUPANCY_DAILY_LIMIT
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return DEFAULT_OCCUPANCY_DAILY_LIMIT
  return Math.floor(n)
}

/** YYYY-MM-DD in America/Chicago. */
export function chicagoDay(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function occupancyDailyKey(uid, now = new Date()) {
  return `occupancy:daily:${uid}:${chicagoDay(now)}`
}

async function incrKey(key) {
  if (kvAvailable && kv) {
    let count
    try {
      if (typeof kv.incr === 'function') count = await kv.incr(key)
      else if (typeof kv.incrBy === 'function') count = await kv.incrBy(key, 1)
      else throw new Error('KV has no INCR')
    } catch (error) {
      console.warn('[occupancy] counter increment failed; refusing provider call', error?.message || error)
      return null
    }
    count = Number(count)
    if (!Number.isFinite(count)) return null
    if (count === 1 && typeof kv.expire === 'function') {
      await kv.expire(key, OCCUPANCY_COUNTER_TTL_SEC).catch(() => {})
    }
    return count
  }
  const row = memory.get(key) || { count: 0 }
  row.count += 1
  memory.set(key, row)
  return row.count
}

async function decrKey(key) {
  if (kvAvailable && kv && typeof kv.decr === 'function') {
    try { await kv.decr(key) } catch { /* a refund miss must not throw */ }
    return
  }
  const row = memory.get(key)
  if (row) row.count = Math.max(0, row.count - 1)
}

/**
 * Reserve one uncached occupancy lookup for this user and Chicago day.
 * Cache hits must not call this. Over the limit, no provider call should follow.
 */
export async function reserveOccupancyLookup({ uid, now = new Date() } = {}) {
  if (!uid) return { allowed: false, count: occupancyDailyLimit(), day: chicagoDay(now) }
  const limit = occupancyDailyLimit()
  const day = chicagoDay(now)
  const key = occupancyDailyKey(uid, now)
  const count = await incrKey(key)
  if (count == null || count > limit) {
    return { allowed: false, count: count ?? limit, day, key }
  }
  return { allowed: true, count, day, key }
}

export async function refundOccupancyLookup({ uid, now = new Date() } = {}) {
  if (!uid) return
  await decrKey(occupancyDailyKey(uid, now))
}
