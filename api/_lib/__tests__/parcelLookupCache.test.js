import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => new Map())

vi.mock('../kvBootstrap.js', () => ({ kv: null, kvAvailable: false }))
vi.mock('../r2ObjectCache.js', () => ({
  getR2Object: async (key) => store.get(key) ?? null,
  putR2Object: async (key, body) => {
    store.set(key, Buffer.from(body))
  },
}))

import {
  PARCEL_LOOKUP_DATA_VERSION,
  lridCacheKey,
  pointCacheKey,
  readParcelLookupCache,
  writeParcelLookupCache,
  writeParcelLookupMiss,
} from '../parcelLookupCache.js'

const LRID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

describe('parcel lookup cache', () => {
  beforeEach(() => {
    store.clear()
    vi.stubEnv('R2_ACCOUNT_ID', 'acc')
    vi.stubEnv('R2_ACCESS_KEY_ID', 'key')
    vi.stubEnv('R2_SECRET_ACCESS_KEY', 'secret')
    vi.stubEnv('R2_BUCKET_NAME', 'bucket')
  })

  it('keeps an empty lookup for about an hour, then lets the next click try again', async () => {
    await writeParcelLookupMiss({ lrid: LRID, lat: 32.7767, lng: -96.797 })
    const hit = await readParcelLookupCache({ lrid: LRID, lat: 32.7767, lng: -96.797 })
    expect(hit).toEqual({ miss: true, source: 'negative' })
    const byPoint = await readParcelLookupCache({ lat: 32.776701, lng: -96.797001 })
    expect(byPoint).toEqual({ miss: true, source: 'negative' })

    const raw = JSON.parse(store.get(lridCacheKey(LRID)).toString())
    raw.expiresAt = Date.now() - 1000
    store.set(lridCacheKey(LRID), Buffer.from(JSON.stringify(raw)))
    store.set(pointCacheKey(32.7767, -96.797), Buffer.from(JSON.stringify(raw)))
    expect(await readParcelLookupCache({ lrid: LRID, lat: 32.7767, lng: -96.797 })).toBeNull()
  })

  it('keys details by the current parcel dataset version', () => {
    expect(PARCEL_LOOKUP_DATA_VERSION).toBe('v2')
    expect(lridCacheKey(LRID)).toBe(`parcels/lookup/v2/lrid/${LRID}.json`)
    expect(pointCacheKey(32.7, -96.8)).toBe('parcels/lookup/v2/pt/32.70000/-96.80000.json')
  })

  it('prefers a stored parcel over a miss shape', async () => {
    await writeParcelLookupCache({
      lrid: LRID,
      lat: 32.7,
      lng: -96.8,
      properties: { lrid: LRID, ownername: 'Ada' },
      source: 'wfs',
    })
    const hit = await readParcelLookupCache({ lrid: LRID })
    expect(hit.properties.ownername).toBe('Ada')
    expect(hit.miss).toBeUndefined()
  })
})
