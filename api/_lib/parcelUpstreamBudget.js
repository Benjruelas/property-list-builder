import { kv, kvAvailable } from './kvBootstrap.js'
import { sendJson } from './sendJson.js'

/**
 * Upstream LandRecords budget for parcel tiles and occupancy lookups.
 *
 * The provider allowance is 20,000 tiles per calendar month. Counters use
 * America/Chicago (US Central, CST/CDT) so the month and the day roll over
 * together. Keys:
 *   ratelimit:parcel-up:m:YYYY-MM              tile and occupancy, hard cap
 *   ratelimit:parcel-up:g:YYYY-MM-DD           tile and occupancy, daily cap
 *   ratelimit:parcel-up:ip:<ip>:YYYY-MM-DD     tile and occupancy, per address
 *   ratelimit:parcel-up:lookup:m:YYYY-MM       point/lrid lookups, count only
 *   ratelimit:parcel-up:lookup:d:YYYY-MM-DD    point/lrid lookups, that day
 *
 * CDN hits never reach this module. Callers must run it only after an R2
 * miss, and only a call that is about to contact the provider is counted.
 * Redis stores these integer counters, not tile bodies.
 *
 * PARCEL_MONTHLY_CAP defaults to 19,000 (5% under the allowance).
 * PARCEL_DAILY_CAP defaults to 1,500 so one day cannot spend the month.
 * PARCEL_IP_DAILY_CAP defaults to 300 for a single address, tiles and
 * occupancy together. These replace LANDRECORDS_DAILY_UPSTREAM_LIMIT,
 * LANDRECORDS_TILE_IP_DAILY, and LANDRECORDS_BBOX_IP_DAILY.
 */

export const BUDGET_TIME_ZONE = 'America/Chicago'
export const DEFAULT_MONTHLY = 19000
export const DEFAULT_GLOBAL_DAILY = 1500
export const DEFAULT_IP_DAILY = 300
export const MONTHLY_WARN_RATIOS = [0.5, 0.8, 0.95]
export const DAILY_WARN_RATIO = 0.8

const MONTH_TTL_SEC = 40 * 86400
const DAY_TTL_SEC = 3 * 86400
const memory = new Map()
const warned = new Set()

function positiveInt(value, fallback) {
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function upstreamLimits() {
  return {
    monthly: positiveInt(process.env.PARCEL_MONTHLY_CAP, DEFAULT_MONTHLY),
    daily: positiveInt(process.env.PARCEL_DAILY_CAP, DEFAULT_GLOBAL_DAILY),
    ip: positiveInt(process.env.PARCEL_IP_DAILY_CAP, DEFAULT_IP_DAILY),
  }
}

export function zonedParts(now = new Date(), timeZone = BUDGET_TIME_ZONE) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const bag = {
    year: '1970', month: '01', day: '01', hour: '00', minute: '00', second: '00',
  }
  for (const part of fmt.formatToParts(now)) {
    if (part.type !== 'literal') bag[part.type] = part.value
  }
  if (bag.hour === '24') bag.hour = '00'
  return bag
}

/** Wall-clock YYYY-MM-DD in America/Chicago. */
export function upstreamDay(now = new Date()) {
  const parts = zonedParts(now)
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** Wall-clock YYYY-MM in America/Chicago. */
export function upstreamMonth(now = new Date()) {
  return upstreamDay(now).slice(0, 7)
}

function wallTimeToUtc(year, month, day, hour, minute, second, timeZone) {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second)
  const got = zonedParts(new Date(utcGuess), timeZone)
  const gotUtc = Date.UTC(+got.year, +got.month - 1, +got.day, +got.hour, +got.minute, +got.second)
  return new Date(utcGuess - (gotUtc - utcGuess))
}

export function secondsUntilNextDay(now = new Date(), timeZone = BUDGET_TIME_ZONE) {
  const parts = zonedParts(now, timeZone)
  const next = wallTimeToUtc(+parts.year, +parts.month, +parts.day + 1, 0, 0, 0, timeZone)
  return Math.max(60, Math.ceil((next.getTime() - now.getTime()) / 1000))
}

export function secondsUntilNextMonth(now = new Date(), timeZone = BUDGET_TIME_ZONE) {
  const parts = zonedParts(now, timeZone)
  const next = wallTimeToUtc(+parts.year, +parts.month + 1, 1, 0, 0, 0, timeZone)
  return Math.max(60, Math.ceil((next.getTime() - now.getTime()) / 1000))
}

function memoryIncr(fullKey, windowSec) {
  const now = Date.now()
  const entry = memory.get(fullKey)
  if (!entry || entry.reset <= now) {
    memory.set(fullKey, { count: 1, reset: now + windowSec * 1000 })
    return 1
  }
  entry.count += 1
  return entry.count
}

function memoryDecr(fullKey) {
  const entry = memory.get(fullKey)
  if (!entry) return 0
  entry.count = Math.max(0, entry.count - 1)
  return entry.count
}

function memoryRead(fullKey) {
  const entry = memory.get(fullKey)
  if (!entry || entry.reset <= Date.now()) return 0
  return entry.count
}

async function incrCounter(fullKey, windowSec) {
  if (!kvAvailable || !kv) return memoryIncr(fullKey, windowSec)
  let count
  try {
    if (typeof kv.incr === 'function') count = await kv.incr(fullKey)
    else if (typeof kv.incrBy === 'function') count = await kv.incrBy(fullKey, 1)
    else throw new Error('KV has no INCR')
  } catch (error) {
    console.warn(
      '[parcel-upstream] counter increment failed; refusing provider call',
      error?.message || error,
    )
    return null
  }
  count = Number(count)
  if (!Number.isFinite(count)) return null
  if (count === 1 && typeof kv.expire === 'function') {
    kv.expire(fullKey, windowSec).catch(() => {})
  }
  return count
}

async function refund(fullKey) {
  if (!fullKey) return
  if (!kvAvailable || !kv) {
    memoryDecr(fullKey)
    return
  }
  try {
    if (typeof kv.decr === 'function') await kv.decr(fullKey)
    else if (typeof kv.decrBy === 'function') await kv.decrBy(fullKey, 1)
  } catch (error) {
    console.warn('[parcel-upstream] counter refund failed', error?.message || error)
  }
}

async function readCount(fullKey) {
  if (!kvAvailable || !kv) return memoryRead(fullKey)
  try {
    const value = await kv.get(fullKey)
    if (value == null || value === '') return 0
    const count = Number(value)
    return Number.isFinite(count) ? count : 0
  } catch {
    return memoryRead(fullKey)
  }
}

/**
 * Reserve one provider call. The increment is refunded when the cap is
 * already spent, so a refusal does not count as a provider call.
 * A counter outage refuses the call (fail closed) so a Redis blip cannot
 * walk past the monthly allowance.
 */
async function reserve(fullKey, limit, windowSec) {
  const count = await incrCounter(fullKey, windowSec)
  if (count == null) return { ok: false, count: limit, fullKey, failed: true }
  if (count > limit) {
    await refund(fullKey)
    return { ok: false, count: limit, fullKey, failed: false }
  }
  return { ok: true, count, fullKey, failed: false }
}

function isNativeRedis(client) {
  return Boolean(client && typeof client.connect === 'function' && typeof client.hIncrBy === 'function')
}

/**
 * node-redis applies only uppercase NX/EX. Lowercase nx/ex is ignored, so the
 * warning flag would stay forever. @vercel/kv expects the lowercase names.
 * kvBootstrap rewrites lowercase on the REDIS_URL client; this still passes
 * the shape that client applies.
 */
function warnFlagSetOptions(ttlSec) {
  const seconds = Math.max(1, Math.floor(Number(ttlSec) || 0))
  if (isNativeRedis(kv)) return { NX: true, EX: seconds }
  return { nx: true, ex: seconds }
}

async function warnOnce(flag, message, ttlSec) {
  if (warned.has(flag)) return
  if (kvAvailable && kv && typeof kv.set === 'function') {
    try {
      const result = await kv.set(`ratelimit:${flag}`, '1', warnFlagSetOptions(ttlSec))
      const won = result === 'OK' || result === true
      if (!won) {
        warned.add(flag)
        return
      }
    } catch {
      // A missed log is safer than refusing to notice the threshold.
    }
  }
  warned.add(flag)
  console.warn(message)
}

async function warnMonthly(month, count, limit) {
  for (const ratio of MONTHLY_WARN_RATIOS) {
    const mark = Math.max(1, Math.ceil(limit * ratio))
    if (count < mark) continue
    const pct = Math.round(ratio * 100)
    await warnOnce(
      `parcel-up:m:${month}:warn:${pct}`,
      `[parcel-upstream] monthly provider usage reached ${pct}% (${count}/${limit}) for ${month} ${BUDGET_TIME_ZONE}`,
      MONTH_TTL_SEC,
    )
  }
}

async function warnDaily(day, count, limit) {
  const mark = Math.max(1, Math.ceil(limit * DAILY_WARN_RATIO))
  if (count < mark) return
  await warnOnce(
    `parcel-up:g:${day}:warn:80`,
    `[parcel-upstream] ${count} provider calls on ${day} ${BUDGET_TIME_ZONE}, daily budget ${limit}`,
    DAY_TTL_SEC,
  )
}

function deny(scope, retryAfter, count) {
  return {
    allowed: false,
    scope,
    retryAfter: Math.max(60, Number(retryAfter) || 3600),
    count,
    status: scope === 'monthly' ? 503 : 429,
  }
}

/**
 * Count one provider call (tile or occupancy) and refuse it when the
 * monthly, daily, or per-IP budget is spent.
 */
export async function consumeUpstreamParcelCall({
  ip = 'unknown',
  kind = 'tile',
  day,
  month,
  now,
} = {}) {
  const clock = now instanceof Date ? now : new Date()
  const dayKey = day || upstreamDay(clock)
  const monthKey = month || (day ? String(day).slice(0, 7) : upstreamMonth(clock))
  const limits = upstreamLimits()

  const monthly = await reserve(`ratelimit:parcel-up:m:${monthKey}`, limits.monthly, MONTH_TTL_SEC)
  if (!monthly.ok) {
    return deny('monthly', monthly.failed ? 60 : secondsUntilNextMonth(clock), monthly.count)
  }

  const daily = await reserve(`ratelimit:parcel-up:g:${dayKey}`, limits.daily, DAY_TTL_SEC)
  if (!daily.ok) {
    await refund(monthly.fullKey)
    return deny('daily', daily.failed ? 60 : secondsUntilNextDay(clock), daily.count)
  }

  const ipResult = await reserve(
    `ratelimit:parcel-up:ip:${ip}:${dayKey}`,
    limits.ip,
    DAY_TTL_SEC,
  )
  if (!ipResult.ok) {
    await refund(daily.fullKey)
    await refund(monthly.fullKey)
    return deny('ip', ipResult.failed ? 60 : secondsUntilNextDay(clock), ipResult.count)
  }

  await warnMonthly(monthKey, monthly.count, limits.monthly)
  await warnDaily(dayKey, daily.count, limits.daily)
  return {
    allowed: true,
    scope: 'ok',
    kind,
    retryAfter: 0,
    count: monthly.count,
    dailyCount: daily.count,
    status: 200,
  }
}

/**
 * Point and lrid lookups are counted apart from tiles. Unset
 * PARCEL_LOOKUP_MONTHLY_CAP means count only. A positive value is the
 * monthly ceiling and can be turned on without a code change.
 */
export function lookupMonthlyCap() {
  const raw = process.env.PARCEL_LOOKUP_MONTHLY_CAP
  if (raw == null || String(raw).trim() === '') return null
  const cap = Number.parseInt(String(raw), 10)
  return Number.isFinite(cap) && cap > 0 ? cap : null
}

function lookupKeys(day, month) {
  return {
    month: `ratelimit:parcel-up:lookup:m:${month}`,
    day: `ratelimit:parcel-up:lookup:d:${day}`,
  }
}

/**
 * Count one WMS/WFS lookup. With no monthly cap this always allows the
 * provider call. A counter outage blocks the call only while a cap is set.
 */
export async function consumeParcelLookup({ day, month, now } = {}) {
  const clock = now instanceof Date ? now : new Date()
  const dayKey = day || upstreamDay(clock)
  const monthKey = month || (day ? String(day).slice(0, 7) : upstreamMonth(clock))
  const keys = lookupKeys(dayKey, monthKey)
  const cap = lookupMonthlyCap()

  if (cap == null) {
    const count = await incrCounter(keys.month, MONTH_TTL_SEC)
    const dailyCount = await incrCounter(keys.day, DAY_TTL_SEC)
    return {
      allowed: true,
      scope: 'ok',
      kind: 'lookup',
      retryAfter: 0,
      count: count ?? 0,
      dailyCount: dailyCount ?? 0,
      status: 200,
    }
  }

  const monthly = await reserve(keys.month, cap, MONTH_TTL_SEC)
  if (!monthly.ok) {
    return {
      allowed: false,
      scope: 'lookup',
      retryAfter: monthly.failed ? 60 : secondsUntilNextMonth(clock),
      count: monthly.count,
      status: 503,
    }
  }
  const dailyCount = await incrCounter(keys.day, DAY_TTL_SEC)
  if (dailyCount == null) {
    await refund(keys.month)
    return {
      allowed: false,
      scope: 'lookup',
      retryAfter: 60,
      count: Math.max(0, monthly.count - 1),
      status: 503,
    }
  }
  return {
    allowed: true,
    scope: 'ok',
    kind: 'lookup',
    retryAfter: 0,
    count: monthly.count,
    dailyCount,
    status: 200,
  }
}

/** Month-to-date and day-to-date provider calls. Does not increment. */
export async function readUpstreamUsage({ day, month, now } = {}) {
  const clock = now instanceof Date ? now : new Date()
  const dayKey = day || upstreamDay(clock)
  const monthKey = month || upstreamMonth(clock)
  const limits = upstreamLimits()
  const lookups = lookupKeys(dayKey, monthKey)
  return {
    timeZone: BUDGET_TIME_ZONE,
    month: monthKey,
    day: dayKey,
    monthlyCount: await readCount(`ratelimit:parcel-up:m:${monthKey}`),
    monthlyCap: limits.monthly,
    dailyCount: await readCount(`ratelimit:parcel-up:g:${dayKey}`),
    dailyCap: limits.daily,
    ipDailyCap: limits.ip,
    lookupMonthlyCount: await readCount(lookups.month),
    lookupDailyCount: await readCount(lookups.day),
    lookupMonthlyCap: lookupMonthlyCap(),
  }
}

export function resetUpstreamBudgetState() {
  memory.clear()
  warned.clear()
}

/**
 * Cap refusal. 503 when the month is spent, 429 for the daily and per-IP
 * caps. Cache-Control is no-store so the CDN does not keep the refusal.
 */
export function sendParcelBudgetDenied(res, budget = {}) {
  const retryAfter = Math.max(60, Number(budget.retryAfter) || 3600)
  const status = budget.scope === 'monthly' || budget.status === 503 ? 503 : 429
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With')
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('CDN-Cache-Control', 'no-store')
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store')
  res.setHeader('Retry-After', String(retryAfter))
  sendJson(res, status, {
    error: 'Parcel data is temporarily unavailable.',
    code: 'parcel_budget',
    scope: budget.scope || 'daily',
    retryAfter,
  })
  return res
}
