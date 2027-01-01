/**
 * Cache policy for parcel tiles and occupancy chunks.
 *
 * These payloads are not user-specific, so they stay public and the CDN can
 * store them. Browser max-age is shorter than the CDN so a reload can recheck
 * Vercel without a new provider call. R2 is the long-term copy behind that.
 *
 * Vector tiles are assessor geometry and rarely change, so the CDN keeps them
 * for 30 days and will serve a stale copy for another 7 days while one refresh
 * reads R2. Occupancy (owner and mailing, which change when a property sells)
 * stays for 7 days on the CDN and one more day stale.
 *
 * Bump TILE_CACHE_VERSION or BBOX_CACHE_VERSION to refresh everything.
 */

export const TILE_PROVIDER = 'landrecords'
export const TILE_CACHE_VERSION = 'v5'
/**
 * Older R2 prefixes for z16 and below. A hit is copied into the current
 * version so a version bump does not call Landstats. z17 and above are not
 * read from these prefixes: that zoom is a different, older dataset.
 */
export const TILE_CACHE_PREVIOUS_VERSIONS = ['v4']
export const BBOX_CACHE_VERSION = 'v1'

const DAY_SECONDS = 24 * 60 * 60
const DAY_MS = DAY_SECONDS * 1000

export const TILE_BROWSER_SECONDS = 7 * DAY_SECONDS
export const TILE_CDN_SECONDS = 30 * DAY_SECONDS
export const TILE_SWR_SECONDS = 7 * DAY_SECONDS
export const R2_TILE_TTL_MS = 365 * DAY_MS

export const BBOX_BROWSER_SECONDS = 1 * DAY_SECONDS
export const BBOX_CDN_SECONDS = 7 * DAY_SECONDS
export const BBOX_SWR_SECONDS = 1 * DAY_SECONDS
export const R2_BBOX_TTL_MS = 30 * DAY_MS

export const TRANSIENT_CACHE_CONTROL = 'private, no-store'

/** 410/204 must not sit on the CDN for 30 days or they pin a parent-tile fallback. */
export const EMPTY_TILE_SECONDS = 60

export function tileObjectKey(z, x, y, version = TILE_CACHE_VERSION) {
  return `tiles/${TILE_PROVIDER}/${version}/${z}/${x}/${y}.pbf`
}

/** Pre-version R2 keys. Read on miss so a deploy does not refetch the provider. */
export function legacyTileObjectKey(z, x, y) {
  return `tiles/${z}/${x}/${y}.pbf`
}

export function bboxObjectKey(z, x, y) {
  return `parcel-bbox/${TILE_PROVIDER}/${BBOX_CACHE_VERSION}/${z}/${x}/${y}.json`
}

export function applyPublicCache(res, { browserSeconds, cdnSeconds, swrSeconds }) {
  const browser = `public, max-age=${browserSeconds}`
  const cdn = `public, s-maxage=${cdnSeconds}, stale-while-revalidate=${swrSeconds}`
  res.setHeader('Cache-Control', browser)
  res.setHeader('CDN-Cache-Control', cdn)
  res.setHeader('Vercel-CDN-Cache-Control', cdn)
}

export function applyTileCache(res) {
  applyPublicCache(res, {
    browserSeconds: TILE_BROWSER_SECONDS,
    cdnSeconds: TILE_CDN_SECONDS,
    swrSeconds: TILE_SWR_SECONDS,
  })
}

export function applyEmptyTileCache(res) {
  const value = `public, max-age=${EMPTY_TILE_SECONDS}`
  const cdn = `public, s-maxage=${EMPTY_TILE_SECONDS}`
  res.setHeader('Cache-Control', value)
  res.setHeader('CDN-Cache-Control', cdn)
  res.setHeader('Vercel-CDN-Cache-Control', cdn)
}

export function applyBboxCache(res) {
  applyPublicCache(res, {
    browserSeconds: BBOX_BROWSER_SECONDS,
    cdnSeconds: BBOX_CDN_SECONDS,
    swrSeconds: BBOX_SWR_SECONDS,
  })
}
