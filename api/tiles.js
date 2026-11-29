import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { enforceIpRateLimit } from './_lib/rateLimit.js'
import {
  emptyParcelTileStatus,
  isTransientParcelUpstreamStatus,
  isRetryableParcelUpstreamStatus,
  transientParcelTileStatus,
} from './_lib/parcelTileEmpty.js'
import { landRecordsAuthHeaders, originParcelTileUrls } from './_lib/landRecordsAuth.js'
import { prepareParcelTile } from './_lib/dedupeParcelTile.js'

const TTL_MS = 90 * 24 * 60 * 60 * 1000 // 90 days
const EMPTY_MARKER = Buffer.alloc(0)
const TILE_CACHE_CONTROL = 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=3600'
const TRANSIENT_CACHE_CONTROL = 'private, no-store'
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
  res.setHeader('Cache-Control', TILE_CACHE_CONTROL)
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
    // 401/403: next candidate URL (advertised XYZ). Other errors: stop.
    if (upstream.status !== 401 && upstream.status !== 403) {
      return { upstream }
    }
  }

  if (lastUpstream) return { upstream: lastUpstream }
  return { error: lastError }
}

let _s3
function getS3() {
  if (_s3) return _s3
  _s3 = new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  })
  return _s3
}

async function getFromR2(key) {
  try {
    const res = await getS3().send(new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
    }))
    const age = Date.now() - (res.LastModified?.getTime() ?? 0)
    if (age > TTL_MS) return null // stale
    const chunks = []
    for await (const chunk of res.Body) chunks.push(chunk)
    return Buffer.concat(chunks)
  } catch (e) {
    if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null
    throw e
  }
}

function putToR2(key, body) {
  return getS3().send(new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    Body: body,
    ContentType: 'application/x-protobuf',
  }))
}

/**
 * The app already in the store paints both LandRecords layers and keeps a
 * tile owner name. Rewrite each tile on the way out: one outline per lot,
 * and no ownername, so that app draws the lot once and loads the live owner.
 * The raw R2 object stays untouched. `served-v1` is the rewritten copy.
 */
function sendPreparedTile(res, raw, servedKey) {
  let body = raw
  try {
    const prepared = prepareParcelTile(raw)
    if (prepared?.length) {
      body = prepared
      if (servedKey) putToR2(servedKey, body).catch((e) => console.error('R2 served-tile write error:', e.message))
    }
  } catch (e) {
    console.error('parcel tile prepare failed:', e.message)
  }
  res.setHeader('Content-Type', 'application/x-protobuf')
  res.setHeader('Cache-Control', TILE_CACHE_CONTROL)
  return res.status(200).send(body)
}

export default async function handler(req, res) {
  // Map tiles can't carry a bearer token, so throttle abuse per-IP instead.
  if (await enforceIpRateLimit(req, res, { name: 'tiles', limit: 4000, windowSec: 60 })) return

  const { z, x, y } = req.query
  if (!z || !x || !y) {
    return res.status(400).json({ error: 'z, x, y required' })
  }

  const zi = parseInt(z, 10)
  const xi = parseInt(x, 10)
  const yi = parseInt(y, 10)
  const r2Key = `tiles/${zi}/${xi}/${yi}.pbf`
  const servedKey = `tiles/served-v1/${zi}/${xi}/${yi}.pbf`

  // Rewritten tiles (one outline, no cached owner). The installed app requests
  // the same z/x/y, so this is what it draws without a new build.
  try {
    const served = await getFromR2(servedKey)
    if (served?.length) {
      res.setHeader('Content-Type', 'application/x-protobuf')
      res.setHeader('Cache-Control', TILE_CACHE_CONTROL)
      return res.status(200).send(served)
    }
  } catch (e) {
    console.error('R2 served-tile read error:', e.message)
  }

  // 1. Check R2 cache
  try {
    const cached = await getFromR2(r2Key)
    if (cached !== null) {
      if (cached.length === 0) {
        // Empty marker — no parcels at this z/x/y (may exist on a parent zoom)
        return sendEmptyTile(res, zi)
      }
      return sendPreparedTile(res, cached, servedKey)
    }
  } catch (e) {
    console.error('R2 read error (falling through to origin):', e.message)
  }

  // 2. Fetch from LandRecords (TMS Y-flip is applied only for /tms/ bases).
  const { upstream, error: fetchError } = await fetchLandRecordsPbf(zi, xi, yi)
  if (fetchError || !upstream) {
    console.error('LandRecords fetch error:', fetchError?.message || 'no response')
    return sendTransientTile(res, zi)
  }

  if (upstream.status === 404 || upstream.status === 204) {
    // No parcels at this zoom — cache empty marker so we don't re-fetch
    putToR2(r2Key, EMPTY_MARKER).catch(() => {})
    return sendEmptyTile(res, zi)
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
    putToR2(r2Key, EMPTY_MARKER).catch(() => {})
    return sendEmptyTile(res, zi)
  }

  // 3. Keep the raw tile, and return the single-outline copy.
  putToR2(r2Key, buf).catch(e => console.error('R2 write error:', e.message))
  return sendPreparedTile(res, buf, servedKey)
}
