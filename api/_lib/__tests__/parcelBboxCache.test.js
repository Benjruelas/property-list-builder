import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadOccupancyChunks } from '../parcelBboxCache.js'
import { bboxObjectKey } from '../parcelCachePolicy.js'
import { readVersionedObject } from '../r2ObjectCache.js'
import {
  applyBboxCache,
  applyTileCache,
  BBOX_BROWSER_SECONDS,
  BBOX_CACHE_VERSION,
  BBOX_CDN_SECONDS,
  BBOX_SWR_SECONDS,
  R2_BBOX_TTL_MS,
  R2_TILE_TTL_MS,
  TILE_BROWSER_SECONDS,
  TILE_CACHE_VERSION,
  TILE_CDN_SECONDS,
  TILE_SWR_SECONDS,
} from '../parcelCachePolicy.js'

describe('parcel chunk cache', () => {
  it('calls the provider once per chunk and then serves R2', async () => {
    const store = new Map()
    let fetches = 0
    const tiles = [{ z: 16, x: 15148, y: 26345 }]
    const deps = {
      tiles,
      get: async (key) => (store.has(key) ? store.get(key) : null),
      put: async (key, body) => { store.set(key, body) },
      allowUpstream: async () => ({ allowed: true }),
      fetchChunk: async () => {
        fetches += 1
        return { 'lrid-1': { owneraddr: '1 Main', homestead_exemption: 'Y' } }
      },
    }
    const first = await loadOccupancyChunks(deps)
    const second = await loadOccupancyChunks(deps)
    expect(fetches).toBe(1)
    expect(first.upstream).toBe(1)
    expect(second.hits).toBe(1)
    expect(second.upstream).toBe(0)
    expect(second.occupancy['lrid-1'].owneraddr).toBe('1 Main')
    expect(store.has(bboxObjectKey(16, 15148, 26345))).toBe(true)
  })

  it('does not call the provider when the daily budget is spent', async () => {
    let fetches = 0
    const result = await loadOccupancyChunks({
      tiles: [{ z: 16, x: 1, y: 2 }],
      get: async () => null,
      put: async () => {},
      allowUpstream: async () => ({ allowed: false, retryAfter: 90 }),
      fetchChunk: async () => {
        fetches += 1
        return {}
      },
    })
    expect(fetches).toBe(0)
    expect(result.limited).toBe(true)
    expect(result.retryAfter).toBe(90)
  })

  it('serves a stale chunk when the budget is spent and does not call the provider', async () => {
    let fetches = 0
    const result = await loadOccupancyChunks({
      tiles: [{ z: 16, x: 1, y: 2 }],
      get: async () => null,
      getStale: async () => JSON.stringify({ 'lrid-9': { owneraddr: '9 Oak' } }),
      put: async () => {},
      allowUpstream: async () => ({ allowed: false, retryAfter: 90, scope: 'monthly', status: 503 }),
      fetchChunk: async () => {
        fetches += 1
        return {}
      },
    })
    expect(fetches).toBe(0)
    expect(result.limited).toBe(true)
    expect(result.hits).toBe(1)
    expect(result.occupancy['lrid-9'].owneraddr).toBe('9 Oak')
  })

  it('reads a legacy tile key without a second provider fetch', async () => {
    const store = new Map()
    store.set('tiles/14/1/2.pbf', Buffer.from('pbf'))
    const body = await readVersionedObject({
      get: async (key) => (store.has(key) ? store.get(key) : null),
      put: async (key, value) => { store.set(key, value) },
      key: 'tiles/landrecords/v5/14/1/2.pbf',
      legacyKey: 'tiles/14/1/2.pbf',
    })
    expect(body.toString()).toBe('pbf')
    expect(store.get('tiles/landrecords/v5/14/1/2.pbf').toString()).toBe('pbf')
  })

  it('keeps production lifetimes and uses the version keys as the purge', () => {
    const day = 24 * 60 * 60
    expect(TILE_CACHE_VERSION).toBe('v5')
    expect(BBOX_CACHE_VERSION).toBe('v1')
    expect(TILE_BROWSER_SECONDS).toBe(7 * day)
    expect(TILE_CDN_SECONDS).toBe(30 * day)
    expect(TILE_SWR_SECONDS).toBe(7 * day)
    expect(R2_TILE_TTL_MS).toBe(365 * day * 1000)
    expect(BBOX_BROWSER_SECONDS).toBe(1 * day)
    expect(BBOX_CDN_SECONDS).toBe(7 * day)
    expect(BBOX_SWR_SECONDS).toBe(1 * day)
    expect(R2_BBOX_TTL_MS).toBe(30 * day * 1000)

    const headers = {}
    const res = { setHeader: (key, value) => { headers[key] = value } }
    applyTileCache(res)
    expect(headers['Cache-Control']).toBe(`public, max-age=${TILE_BROWSER_SECONDS}`)
    expect(headers['Vercel-CDN-Cache-Control']).toBe(
      `public, s-maxage=${TILE_CDN_SECONDS}, stale-while-revalidate=${TILE_SWR_SECONDS}`,
    )
    expect(headers['CDN-Cache-Control']).toBe(headers['Vercel-CDN-Cache-Control'])
    const bbox = {}
    applyBboxCache({ setHeader: (key, value) => { bbox[key] = value } })
    expect(bbox['Cache-Control']).toBe(`public, max-age=${BBOX_BROWSER_SECONDS}`)
    expect(bbox['Vercel-CDN-Cache-Control']).toBe(
      `public, s-maxage=${BBOX_CDN_SECONDS}, stale-while-revalidate=${BBOX_SWR_SECONDS}`,
    )

    const sw = readFileSync(new URL('../../../src/sw.js', import.meta.url), 'utf8')
    expect(sw).toContain("const TILE_CACHE = 'knockscout-map-tiles-v6'")
    expect(sw).not.toContain('knockscout-map-tiles-v5')
    expect(sw).not.toMatch(/statuses:\s*\[\s*200\s*,\s*204\s*,\s*410\s*\]/)
    expect(sw).toContain('maxAgeSeconds: TILE_CDN_SECONDS')
    expect(sw).not.toContain('knockscout-parcel-bbox-v1')
    expect(sw).not.toContain("isSameOriginApi(url.href, '/api/parcel-bbox')")
    expect(sw).toContain("k.startsWith('knockscout-parcel-bbox-')")
    expect(TILE_CDN_SECONDS).toBeGreaterThanOrEqual(TILE_BROWSER_SECONDS)
    expect(BBOX_CDN_SECONDS).toBeGreaterThanOrEqual(BBOX_BROWSER_SECONDS)
  })
})
