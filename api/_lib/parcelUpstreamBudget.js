import { rateLimit } from './rateLimit.js'

/** Combined daily upstream budget for tiles and occupancy. KV key is the counter. */
export const DEFAULT_GLOBAL_DAILY = 5000
export const DEFAULT_TILE_IP_DAILY = 2500
export const DEFAULT_BBOX_IP_DAILY = 200
export const UPSTREAM_WARN_RATIO = 0.8

function positiveInt(value, fallback) {
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function upstreamLimits() {
  return {
    global: positiveInt(process.env.LANDRECORDS_DAILY_UPSTREAM_LIMIT, DEFAULT_GLOBAL_DAILY),
    tileIp: positiveInt(process.env.LANDRECORDS_TILE_IP_DAILY, DEFAULT_TILE_IP_DAILY),
    bboxIp: positiveInt(process.env.LANDRECORDS_BBOX_IP_DAILY, DEFAULT_BBOX_IP_DAILY),
  }
}

export function upstreamDay(now = new Date()) {
  return now.toISOString().slice(0, 10)
}

/**
 * Count one provider call and refuse it when the daily global or per-IP
 * budget is spent. The global KV key `ratelimit:parcel-up:g:<day>` is the
 * day's upstream counter.
 */
export async function consumeUpstreamParcelCall({ ip = 'unknown', kind = 'tile', day } = {}) {
  const stamp = day || upstreamDay()
  const limits = upstreamLimits()
  const ipLimit = kind === 'bbox' ? limits.bboxIp : limits.tileIp
  const ipResult = await rateLimit({
    key: `parcel-up:${kind}:${ip}:${stamp}`,
    limit: ipLimit,
    windowSec: 2 * 86400,
  })
  if (!ipResult.allowed) {
    return {
      allowed: false,
      scope: 'ip',
      retryAfter: ipResult.retryAfter || 3600,
      count: ipResult.count,
    }
  }
  const globalResult = await rateLimit({
    key: `parcel-up:g:${stamp}`,
    limit: limits.global,
    windowSec: 8 * 86400,
  })
  const warnAt = Math.max(1, Math.ceil(limits.global * UPSTREAM_WARN_RATIO))
  if (globalResult.count === warnAt) {
    console.warn(
      `[parcel-upstream] ${globalResult.count} provider calls on ${stamp}, daily budget ${limits.global}`,
    )
  }
  if (!globalResult.allowed) {
    return {
      allowed: false,
      scope: 'global',
      retryAfter: globalResult.retryAfter || 3600,
      count: globalResult.count,
    }
  }
  return { allowed: true, scope: 'ok', retryAfter: 0, count: globalResult.count }
}
