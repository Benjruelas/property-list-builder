/**
 * Cache policy for parcel tiles and occupancy chunks.
 *
 * These payloads are not user-specific, so they stay public and the CDN can
 * store them. Browser max-age is shorter than the CDN so a reload can recheck
 * Vercel without a new provider call. R2 is the long-term copy behind that.
 *
 * Vector tiles are assessor geometry and barely change, so the CDN keeps them
 * for 7 days and will serve a stale copy for another day while one refresh
 * reads R2. Occupancy (mailing / homestead) is corrected more often, so the
 * CDN keeps a chunk for 1 day and serves it stale for 6 hours.
 */

export const TILE_PROVIDER = 'landrecords'
export const TILE_CACHE_VERSION = 'v4'
export const BBOX_CACHE_VERSION = 'v1'

export const TILE_BROWSER_SECONDS = 24 * 60 * 60
export const TILE_CDN_SECONDS = 7 * 24 * 60 * 60
export const TILE_SWR_SECONDS = 24 * 60 * 60
export const R2_TILE_TTL_MS = 90 * 24 * 60 * 60 * 1000

export const BBOX_BROWSER_SECONDS = 6 * 60 * 60
export const BBOX_CDN_SECONDS = 24 * 60 * 60
export const BBOX_SWR_SECONDS = 6 * 60 * 60
export const R2_BBOX_TTL_MS = 7 * 24 * 60 * 60 * 1000

export const TRANSIENT_CACHE_CONTROL = 'private, no-store'

export function tileObjectKey(z, x, y) {
  return `tiles/${TILE_PROVIDER}/${TILE_CACHE_VERSION}/${z}/${x}/${y}.pbf`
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

export function applyBboxCache(res) {
  applyPublicCache(res, {
    browserSeconds: BBOX_BROWSER_SECONDS,
    cdnSeconds: BBOX_CDN_SECONDS,
    swrSeconds: BBOX_SWR_SECONDS,
  })
}
