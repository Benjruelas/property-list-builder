import { enforceIpRateLimit, clientIp } from './_lib/rateLimit.js'
import {
  emptyParcelTileStatus,
  isTransientParcelUpstreamStatus,
  isRetryableParcelUpstreamStatus,
  transientParcelTileStatus,
} from './_lib/parcelTileEmpty.js'
import { landRecordsAuthHeaders, originParcelTileUrls } from './_lib/landRecordsAuth.js'
import {
  applyTileCache,
  legacyTileObjectKey,
  R2_TILE_TTL_MS,
  tileObjectKey,
  TRANSIENT_CACHE_CONTROL,
} from './_lib/parcelCachePolicy.js'
import { getR2Object, putR2Object, readVersionedObject } from './_lib/r2ObjectCache.js'
import {
  consumeMeter,
  latchMeterExhausted,
  meterFromProvider,
  sendParcelBudgetDenied,
} from './_lib/parcelUpstreamBudget.js'

const EMPTY_MARKER = Buffer.alloc(0)
const TRANSIENT_RETRY_DELAY_MS = 250

/**
 * LandRecords coverage is a sparse pyramid. MapLibre treats HTTP 204 as a successful
 * empty tile and will NOT keep parent tiles — parcels vanish when zooming into a
 * missing level. Status 410 (Gone) marks the tile as errored so MapLibre keeps
 * lower-z parents (maplibre-gl-js#5692).
 *
 * At the source minzoom there is no parent to keep, so return 204 (silent blank)
 * instead of 410 (which would only spam the console). Cedar Hill (and other
 * metros) have scattered z15 holes whose z14 parents still have parcels, so
 * minzoom is 14 — see api/_lib/parcelTileEmpty.js.
 */
function sendEmptyTile(res, zi) {
  applyTileCache(res)
  return res.status(emptyParcelTileStatus(zi)).end()
}

/**
 * Origin 401/403/5xx is a flake, not a missing parcel. Do not write an R2 empty
 * marker (that would punch a 90-day hole). 410 above minzoom keeps parents;
 * 503 at minzoom asks MapLibre to retry.
 */
function sendTransientTile(res, zi, upstreamStatus) {
  res.setHeader('Cache-Control', TRANSIENT_CACHE_CONTROL)
  if (upstreamStatus) res.setHeader('X-Upstream-Status', String(upstreamStatus))
  return res.status(transientParcelTileStatus(zi)).end()
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchOnce(url, headers) {
  return fetch(url, { headers })
}

/**
 * Cloudflare 403s `User-Agent: node`. Use a real UA, and if the configured
 * GWC TMS path still 401/403, try the XYZ path the API root advertises.
 */
async function fetchLandRecordsPbf(zi, xi, yi) {
  const headers = landRecordsAuthHeaders()
  const urls = originParcelTileUrls(zi, xi, yi)
  let lastError
  let lastUpstream

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i]
    let upstream
    try {
      upstream = await fetchOnce(url, headers)
    } catch (e) {
      lastError = e
      if (i === urls.length - 1) break
      continue
    }

    if (upstream.ok || upstream.status === 404 || upstream.status === 204) {
      return { upstream }
    }

    if (isRetryableParcelUpstreamStatus(upstream.status)) {
      try {
        await delay(TRANSIENT_RETRY_DELAY_MS)
        upstream = await fetchOnce(url, headers)
        if (upstream.ok || upstream.status === 404 || upstream.status === 204) {
          return { upstream }
        }
      } catch (e) {
        lastError = e
        lastUpstream = upstream
        continue
      }
    }

    lastUpstream = upstream
    // 429: the tile meter is spent. Do not try the next URL.
    if (upstream.status === 429) return { upstream }
    // 401/403: next candidate URL (advertised XYZ). Other errors: stop.
    if (upstream.status !== 401 && upstream.status !== 403) {
      return { upstream }
    }
  }

  if (lastUpstream) return { upstream: lastUpstream }
  return { error: lastError }
}

function readTile(key, ttlMs = R2_TILE_TTL_MS) {
  return getR2Object(key, ttlMs)
}

function readCachedTile(zi, xi, yi, ttlMs) {
  return readVersionedObject({
    get: (key) => readTile(key, ttlMs),
    put: (key, body) => writeTile(key, body).catch(() => {}),
    key: tileObjectKey(zi, xi, yi),
    legacyKey: legacyTileObjectKey(zi, xi, yi),
  })
}

function sendTileBytes(res, zi, body, cacheState) {
  res.setHeader('X-Parcel-Cache', cacheState)
  if (body.length === 0) return sendEmptyTile(res, zi)
  res.setHeader('Content-Type', 'application/x-protobuf')
  applyTileCache(res)
  return res.status(200).send(body)
}

function writeTile(key, body) {
  return putR2Object(key, body, 'application/x-protobuf')
}

export default async function handler(req, res) {
  // Geographic tiles are not user-specific and cannot carry a bearer token.
  // Per-IP throttling is abuse protection. The provider budget is separate
  // and only runs on an R2 miss, so CDN and R2 hits do not count.
  if (await enforceIpRateLimit(req, res, { name: 'tiles', limit: 4000, windowSec: 60 })) return

  const { z, x, y } = req.query
  if (!z || !x || !y) {
    return res.status(400).json({ error: 'z, x, y required' })
  }

  const zi = parseInt(z, 10)
  const xi = parseInt(x, 10)
  const yi = parseInt(y, 10)
  if (![zi, xi, yi].every(Number.isFinite)) {
    return res.status(400).json({ error: 'z, x, y required' })
  }
  const r2Key = tileObjectKey(zi, xi, yi)

  try {
    const cached = await readCachedTile(zi, xi, yi, R2_TILE_TTL_MS)
    if (cached !== null) return sendTileBytes(res, zi, cached, 'r2')
  } catch (e) {
    console.error('R2 read error (falling through to origin):', e.message)
  }

  const budget = await consumeMeter('tile', { ip: clientIp(req) })
  if (!budget.allowed) {
    try {
      // A zero TTL keeps an R2 object past its fresh lifetime. This is not a provider call.
      const stale = await readCachedTile(zi, xi, yi, 0)
      if (stale !== null) return sendTileBytes(res, zi, stale, 'stale')
    } catch (e) {
      console.error('R2 stale read error:', e.message)
    }
    return sendParcelBudgetDenied(res, budget)
  }

  const { upstream, error: fetchError } = await fetchLandRecordsPbf(zi, xi, yi)
  if (fetchError || !upstream) {
    console.error('LandRecords fetch error:', fetchError?.message || 'no response')
    return sendTransientTile(res, zi)
  }

  if (upstream.status === 404 || upstream.status === 204) {
    writeTile(r2Key, EMPTY_MARKER).catch(() => {})
    res.setHeader('X-Parcel-Cache', 'miss')
    return sendEmptyTile(res, zi)
  }

  if (upstream.status === 429) {
    let meter = 'tile'
    try {
      const text = await upstream.text()
      if (text) meter = meterFromProvider(JSON.parse(text)?.meter) || 'tile'
    } catch {
      // Still latch the tile meter.
    }
    await latchMeterExhausted(meter)
    return sendParcelBudgetDenied(res, {
      meter,
      scope: 'monthly',
      status: 503,
      retryAfter: 3600,
    })
  }

  if (!upstream.ok) {
    if (isTransientParcelUpstreamStatus(upstream.status)) {
      console.warn(
        `LandRecords tile ${zi}/${xi}/${yi} upstream ${upstream.status}; not caching`,
      )
      return sendTransientTile(res, zi, upstream.status)
    }
    return res.status(upstream.status).json({ error: `upstream ${upstream.status}` })
  }

  const buf = Buffer.from(await upstream.arrayBuffer())

  if (buf.length === 0) {
    writeTile(r2Key, EMPTY_MARKER).catch(() => {})
    res.setHeader('X-Parcel-Cache', 'miss')
    return sendEmptyTile(res, zi)
  }

  writeTile(r2Key, buf).catch((e) => console.error('R2 write error:', e.message))

  res.setHeader('Content-Type', 'application/x-protobuf')
  res.setHeader('X-Parcel-Cache', 'miss')
  applyTileCache(res)
  return res.status(200).send(buf)
}
