import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../kvBootstrap.js', () => ({ kv: null, kvAvailable: false }))

import { consumeUpstreamParcelCall } from '../parcelUpstreamBudget.js'

describe('parcel upstream budget', () => {
  beforeEach(() => {
    vi.stubEnv('LANDRECORDS_DAILY_UPSTREAM_LIMIT', '5')
    vi.stubEnv('LANDRECORDS_TILE_IP_DAILY', '10')
    vi.stubEnv('LANDRECORDS_BBOX_IP_DAILY', '2')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('counts provider calls per day and warns near the budget', async () => {
    const day = '2099-06-01'
    const counts = []
    for (let i = 0; i < 5; i += 1) {
      const result = await consumeUpstreamParcelCall({ ip: '10.0.0.1', kind: 'tile', day })
      expect(result.allowed).toBe(true)
      counts.push(result.count)
    }
    expect(counts).toEqual([1, 2, 3, 4, 5])
    expect(console.warn).toHaveBeenCalledTimes(1)
    const blocked = await consumeUpstreamParcelCall({ ip: '10.0.0.8', kind: 'tile', day })
    expect(blocked.allowed).toBe(false)
    expect(blocked.scope).toBe('global')
  })

  it('stops one address before the global budget is spent', async () => {
    vi.stubEnv('LANDRECORDS_DAILY_UPSTREAM_LIMIT', '20')
    const day = '2099-06-02'
    expect((await consumeUpstreamParcelCall({ ip: '10.1.0.1', kind: 'bbox', day })).allowed).toBe(true)
    expect((await consumeUpstreamParcelCall({ ip: '10.1.0.1', kind: 'bbox', day })).allowed).toBe(true)
    const blocked = await consumeUpstreamParcelCall({ ip: '10.1.0.1', kind: 'bbox', day })
    expect(blocked.allowed).toBe(false)
    expect(blocked.scope).toBe('ip')
    const other = await consumeUpstreamParcelCall({ ip: '10.1.0.2', kind: 'bbox', day })
    expect(other.allowed).toBe(true)
  })
})
