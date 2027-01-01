import { kv, kvAvailable } from './kvBootstrap.js'

/**
 * Landstats meters for parcel traffic. Each HTTP request to the provider
 * increments exactly one of these, and a cache hit increments none.
 *
 *   tile     PARCEL_TILE_VECTOR   .pbf cache misses
 *   details  PARCEL_DETAILS       lrid lookup and WMS GetFeatureInfo
 *   query    PARCEL_QUERY         WFS BBOX, including occupancy and the
 *                                 click street-gap fallback
 *
 * The provider window resets at 00:05 UTC on the 1st. A timestamp before
 * that instant still belongs to the previous month. Daily and per-address
 * guards use the UTC date and are our own brakes, scaled from the old
 * 1,500/day and 300/address guards in proportion to each meter's month.
 *
 * Defaults sit 5% under the public Pro allowances:
 *   PARCEL_TILE_MONTHLY_CAP     95000   (allowance 100000)
 *   PARCEL_DETAILS_MONTHLY_CAP  19000   (allowance 20000)
 *   PARCEL_QUERY_MONTHLY_CAP     9500   (allowance 10000)
 *
 * PARCEL_TILE_MONTH_OFFSET, PARCEL_DETAILS_MONTH_OFFSET, and
 * PARCEL_QUERY_MONTH_OFFSET add the provider's already-used count, but only
 * while the provider month equals PARCEL_OFFSET_MONTH (YYYY-MM). January
 * starts at 0 when that var is 2026-12. An admin POST /api/parcel-budget
 * { meter, count } writes the stored counter for the current window instead.
 * Use one of those, not both, for the same usage.
 *
 * Redis stores these integers, not tile or parcel bodies.
 */

export const PROVIDER_RESET_MINUTE = 5
export const METERS = ['tile', 'details', 'query']
export const MONTHLY_WARN_RATIOS = [0.5, 0.8, 0.95]
export const DAILY_WARN_RATIO = 0.8

const MONTH_TTL_SEC = 40 * 86400
const DAY_TTL_SEC = 3 * 86400
const RESET_OFFSET_MS = PROVIDER_RESET_MINUTE * 60 * 1000

const DEFAULTS = {
  tile: { monthly: 95000, daily: 7500, ip: 1500 },
  details: { monthly: 19000, daily: 1500, ip: 300 },
  query: { monthly: 9500, daily: 750, ip: 150 },
}

const memory = new Map()
const warned = new Set()

function positiveInt(value, fallback) {
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function nonNegativeInt(value) {
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

export function normalizeMeter(meter) {
  const name = String(meter || '').toLowerCase()
  if (name === 'bbox' || name === 'occupancy') return 'query'
  if (name === 'lookup') return 'details'
  return METERS.includes(name) ? name : null
}

/** Map a Landstats error body's `meter` field onto our three names. */
export function meterFromProvider(raw) {
  const name = String(raw || '').toUpperCase()
  if (name === 'PARCEL_TILE_VECTOR') return 'tile'
  if (name === 'PARCEL_DETAILS') return 'details'
  if (name === 'PARCEL_QUERY') return 'query'
  return null
}

/**
 * YYYY-MM the dashboard offsets belong to. An explicit PARCEL_OFFSET_MONTH
 * wins. When offsets are set and the var is missing, they stay on 2026-12
 * so a deploy that forgets the var still opens January at zero.
 */
export function offsetMonth() {
  const raw = String(process.env.PARCEL_OFFSET_MONTH || '').trim()
  if (/^\d{4}-\d{2}$/.test(raw)) return raw
  const seeded = ['TILE', 'DETAILS', 'QUERY'].some(
    (name) => nonNegativeInt(process.env[`PARCEL_${name}_MONTH_OFFSET`]) > 0,
  )
  return seeded ? '2026-12' : null
}

/**
 * Dashboard usage for one meter. It counts only in PARCEL_OFFSET_MONTH, so
 * a December seed does not refuse the whole of January.
 */
export function monthOffset(meter, month) {
  const scoped = offsetMonth()
  if (!scoped || scoped !== month) return 0
  const env = String(meter || '').toUpperCase()
  return nonNegativeInt(process.env[`PARCEL_${env}_MONTH_OFFSET`])
}

export function meterLimits(meter, month = providerMonth()) {
  const name = normalizeMeter(meter) || 'tile'
  const env = name.toUpperCase()
  const defaults = DEFAULTS[name]
  return {
    meter: name,
    monthly: positiveInt(process.env[`PARCEL_${env}_MONTHLY_CAP`], defaults.monthly),
    daily: positiveInt(process.env[`PARCEL_${env}_DAILY_CAP`], defaults.daily),
    ip: positiveInt(process.env[`PARCEL_${env}_IP_DAILY_CAP`], defaults.ip),
    offset: monthOffset(name, month),
  }
}

export function upstreamLimits() {
  return {
    tile: meterLimits('tile'),
    details: meterLimits('details'),
    query: meterLimits('query'),
  }
}

/**
 * Provider month. 00:00–00:04:59.999 UTC on the 1st is still the previous
 * month, because Landstats resets at 00:05 UTC.
 */
export function providerMonth(now = new Date()) {
  const shifted = new Date(now.getTime() - RESET_OFFSET_MS)
  return shifted.toISOString().slice(0, 7)
}

/** UTC calendar day for the daily and per-address guards. */
export function providerDay(now = new Date()) {
  return now.toISOString().slice(0, 10)
}

export function upstreamMonth(now = new Date()) {
  return providerMonth(now)
}

export function upstreamDay(now = new Date()) {
  return providerDay(now)
}

export function secondsUntilNextDay(now = new Date()) {
  const next = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0, 0, 0,
  )
  return Math.max(60, Math.ceil((next - now.getTime()) / 1000))
}

export function secondsUntilNextMonth(now = new Date()) {
  const shifted = new Date(now.getTime() - RESET_OFFSET_MS)
  const next = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 1, 0, PROVIDER_RESET_MINUTE, 0)
  return Math.max(60, Math.ceil((next - now.getTime()) / 1000))
}

function monthKey(meter, month) {
  return `ratelimit:parcel-up:${meter}:m:${month}`
}

function dayKey(meter, day) {
  return `ratelimit:parcel-up:${meter}:d:${day}`
}

function ipKey(meter, ip, day) {
  return `ratelimit:parcel-up:${meter}:ip:${ip}:${day}`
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

function memorySet(fullKey, value, windowSec) {
  memory.set(fullKey, {
    count: Math.max(0, Math.floor(Number(value) || 0)),
    reset: Date.now() + windowSec * 1000,
  })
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

function isNativeRedis(client) {
  return Boolean(client && typeof client.connect === 'function' && typeof client.hIncrBy === 'function')
}

function expiryOptions(ttlSec) {
  const seconds = Math.max(1, Math.floor(Number(ttlSec) || 0))
  if (isNativeRedis(kv)) return { EX: seconds }
  return { ex: seconds }
}

function warnFlagSetOptions(ttlSec) {
  const seconds = Math.max(1, Math.floor(Number(ttlSec) || 0))
  if (isNativeRedis(kv)) return { NX: true, EX: seconds }
  return { nx: true, ex: seconds }
}

async function setCounter(fullKey, value, windowSec) {
  const n = Math.max(0, Math.floor(Number(value) || 0))
  if (!kvAvailable || !kv || typeof kv.set !== 'function') {
    memorySet(fullKey, n, windowSec)
    return
  }
  await kv.set(fullKey, String(n), expiryOptions(windowSec))
}

/**
 * Reserve one provider call. The increment is refunded when the cap is
 * already spent, so a refusal does not count. A counter outage refuses
 * the call so a Redis blip cannot walk past the allowance.
 */
async function reserve(fullKey, limit, windowSec, offset = 0) {
  if (offset >= limit) return { ok: false, count: offset, fullKey, failed: false }
  const count = await incrCounter(fullKey, windowSec)
  if (count == null) return { ok: false, count: limit, fullKey, failed: true }
  const effective = count + offset
  if (effective > limit) {
    await refund(fullKey)
    return { ok: false, count: limit, fullKey, failed: false }
  }
  return { ok: true, count: effective, stored: count, fullKey, failed: false }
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

async function warnMonthly(meter, month, count, limit) {
  for (const ratio of MONTHLY_WARN_RATIOS) {
    const mark = Math.max(1, Math.ceil(limit * ratio))
    if (count < mark) continue
    const pct = Math.round(ratio * 100)
    await warnOnce(
      `parcel-up:${meter}:m:${month}:warn:${pct}`,
      `[parcel-upstream] ${meter} usage reached ${pct}% (${count}/${limit}) for ${month}`,
      MONTH_TTL_SEC,
    )
  }
}

async function warnDaily(meter, day, count, limit) {
  const mark = Math.max(1, Math.ceil(limit * DAILY_WARN_RATIO))
  if (count < mark) return
  await warnOnce(
    `parcel-up:${meter}:d:${day}:warn:80`,
    `[parcel-upstream] ${count} ${meter} calls on ${day}, daily budget ${limit}`,
    DAY_TTL_SEC,
  )
}

function deny(meter, scope, retryAfter, count) {
  return {
    allowed: false,
    meter,
    scope,
    retryAfter: Math.max(60, Number(retryAfter) || 3600),
    count,
    status: scope === 'monthly' ? 503 : 429,
  }
}

function windowKeys(meter, { day, month, now, ip }) {
  const clock = now instanceof Date ? now : new Date()
  const dayKeyValue = day || providerDay(clock)
  const monthKeyValue = month || (day ? String(day).slice(0, 7) : providerMonth(clock))
  return {
    clock,
    day: dayKeyValue,
    month: monthKeyValue,
    monthly: monthKey(meter, monthKeyValue),
    daily: dayKey(meter, dayKeyValue),
    ip: ipKey(meter, ip || 'unknown', dayKeyValue),
  }
}

/**
 * Count one HTTP request on a single meter. `tile` and `query` no longer
 * share a counter. `bbox` is an alias for `query`.
 */
export async function consumeMeter(meter, {
  ip = 'unknown',
  day,
  month,
  now,
} = {}) {
  const name = normalizeMeter(meter)
  if (!name) return deny('tile', 'monthly', 60, 0)
  const keys = windowKeys(name, { day, month, now, ip })
  const limits = meterLimits(name, keys.month)

  const monthly = await reserve(keys.monthly, limits.monthly, MONTH_TTL_SEC, limits.offset)
  if (!monthly.ok) {
    return deny(name, 'monthly', monthly.failed ? 60 : secondsUntilNextMonth(keys.clock), monthly.count)
  }

  const daily = await reserve(keys.daily, limits.daily, DAY_TTL_SEC, 0)
  if (!daily.ok) {
    await refund(monthly.fullKey)
    return deny(name, 'daily', daily.failed ? 60 : secondsUntilNextDay(keys.clock), daily.count)
  }

  const ipResult = await reserve(keys.ip, limits.ip, DAY_TTL_SEC, 0)
  if (!ipResult.ok) {
    await refund(daily.fullKey)
    await refund(monthly.fullKey)
    return deny(name, 'ip', ipResult.failed ? 60 : secondsUntilNextDay(keys.clock), ipResult.count)
  }

  await warnMonthly(name, keys.month, monthly.count, limits.monthly)
  await warnDaily(name, keys.day, daily.count, limits.daily)
  return {
    allowed: true,
    scope: 'ok',
    meter: name,
    kind: name,
    retryAfter: 0,
    count: monthly.count,
    dailyCount: daily.count,
    status: 200,
  }
}

/** Tile and occupancy entry. Occupancy (`bbox`) spends the query meter. */
export async function consumeUpstreamParcelCall({
  ip = 'unknown',
  kind = 'tile',
  day,
  month,
  now,
} = {}) {
  const meter = kind === 'bbox' || kind === 'query' ? 'query' : 'tile'
  return consumeMeter(meter, { ip, day, month, now })
}

/**
 * One WMS/WFS attribute lookup (lrid or GetFeatureInfo). This is the
 * details meter, capped on its own. A BBOX search must use consumeMeter('query').
 */
export async function consumeParcelLookup(options = {}) {
  return consumeMeter('details', options)
}

export const BURST_RETRY_SEC = 60

/**
 * A Landstats quota 429 names the spent meter (`PARCEL_DETAILS` and the
 * same for tiles and search). Anything else — HTML, an empty body, a
 * rate-limit burst — is not a monthly exhaustion.
 */
export function exhaustedMeterFromBody(text) {
  if (!text || typeof text !== 'string') return null
  let body
  try {
    body = JSON.parse(text)
  } catch {
    return null
  }
  const named = meterFromProvider(body?.meter)
  if (named) return named
  const error = String(body?.error || '')
  const match = error.match(/PARCEL_TILE_VECTOR|PARCEL_DETAILS|PARCEL_QUERY/)
  if (!match || !/limit|quota|exhausted/i.test(error)) return null
  return meterFromProvider(match[0])
}

export function burstBudget(meter) {
  return {
    allowed: false,
    meter: normalizeMeter(meter) || 'tile',
    scope: 'burst',
    status: 429,
    retryAfter: BURST_RETRY_SEC,
    count: 0,
  }
}

/**
 * Turn an upstream 429 body into either a month latch or a one-minute pause.
 * The latch runs only when the body names a spent parcel meter.
 */
export async function budgetFromUpstream429(text, fallbackMeter) {
  const named = exhaustedMeterFromBody(text)
  if (!named) return { latched: false, budget: burstBudget(fallbackMeter) }
  await latchMeterExhausted(named)
  return {
    latched: true,
    budget: {
      allowed: false,
      meter: named,
      scope: 'monthly',
      status: 503,
      retryAfter: 3600,
      count: 0,
    },
  }
}

/**
 * Landstats answered 429 for this meter. Pin the local month counter at
 * the cap so later requests stop before they reach the provider.
 */
export async function latchMeterExhausted(meter, { now, month } = {}) {
  const name = normalizeMeter(meter) || meterFromProvider(meter)
  if (!name) return null
  const keys = windowKeys(name, { now, month, ip: 'latch' })
  const limits = meterLimits(name, keys.month)
  const storedTarget = Math.max(0, limits.monthly - limits.offset)
  try {
    await setCounter(keys.monthly, storedTarget, MONTH_TTL_SEC)
  } catch (error) {
    console.warn('[parcel-upstream] could not latch meter', name, error?.message || error)
    memorySet(keys.monthly, storedTarget, MONTH_TTL_SEC)
  }
  console.warn(`[parcel-upstream] ${name} latched at cap ${limits.monthly} until ${keys.month} resets`)
  return { meter: name, cap: limits.monthly, month: keys.month }
}

/**
 * Replace the stored month counter. The env offset is not written here;
 * reported usage is stored + offset.
 */
export async function seedMeterCount(meter, count, { now, month } = {}) {
  const name = normalizeMeter(meter)
  if (!name) {
    const error = new Error('meter must be tile, details, or query')
    error.statusCode = 400
    throw error
  }
  const value = Number.parseInt(count, 10)
  if (!Number.isFinite(value) || value < 0) {
    const error = new Error('count must be a non-negative integer')
    error.statusCode = 400
    throw error
  }
  const keys = windowKeys(name, { now, month, ip: 'seed' })
  await setCounter(keys.monthly, value, MONTH_TTL_SEC)
  return readUpstreamUsage({ now, month: keys.month, day: keys.day })
}

async function readMeter(meter, day, month) {
  const limits = meterLimits(meter, month)
  const stored = await readCount(monthKey(meter, month))
  return {
    meter,
    monthlyCount: stored + limits.offset,
    storedCount: stored,
    offset: limits.offset,
    monthlyCap: limits.monthly,
    dailyCount: await readCount(dayKey(meter, day)),
    dailyCap: limits.daily,
    ipDailyCap: limits.ip,
  }
}

/** Month-to-date usage for all three meters. Does not increment. */
export async function readUpstreamUsage({ day, month, now } = {}) {
  const clock = now instanceof Date ? now : new Date()
  const dayKeyValue = day || providerDay(clock)
  const monthKeyValue = month || (day ? String(day).slice(0, 7) : providerMonth(clock))
  const [tile, details, query] = await Promise.all([
    readMeter('tile', dayKeyValue, monthKeyValue),
    readMeter('details', dayKeyValue, monthKeyValue),
    readMeter('query', dayKeyValue, monthKeyValue),
  ])
  return {
    reset: '00:05 UTC on the 1st',
    month: monthKeyValue,
    offsetMonth: offsetMonth(),
    day: dayKeyValue,
    tile,
    details,
    query,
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
  const meter = normalizeMeter(budget.meter) || budget.meter || 'tile'
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With')
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('CDN-Cache-Control', 'no-store')
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store')
  res.setHeader('Retry-After', String(retryAfter))
  const body = {
    error: meter === 'details'
      ? 'More details are unavailable right now.'
      : 'Parcel data is temporarily unavailable.',
    code: 'parcel_budget',
    scope: budget.scope || 'daily',
    meter,
    retryAfter,
  }
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(status).json(body)
  } else {
    res.statusCode = status
    res.body = body
    if (typeof res.setHeader === 'function') res.setHeader('Content-Type', 'application/json')
    if (typeof res.end === 'function') res.end(JSON.stringify(body))
  }
  return res
}
