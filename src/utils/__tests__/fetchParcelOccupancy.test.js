import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../apiBase', () => ({
  resolveApiUrl: (url) => url,
}))

import { fetchParcelOccupancy, fetchViewportOccupancy } from '../fetchParcelOccupancy.js'

describe('fetchViewportOccupancy', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('occupancy fetch must not run')
    }))
  })

  it('never calls /api/parcel-bbox', async () => {
    const result = await fetchViewportOccupancy({
      west: -96.8,
      south: 32.77,
      east: -96.798,
      north: 32.772,
      zoom: 18,
    })
    expect(result).toEqual({ occupancy: {}, key: '', fetched: false })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('asks /api/parcel-occupancy for one tapped parcel', async () => {
    fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ ownerOccupied: 'No', limitReached: false, cached: false, note: '' }),
    })
    const result = await fetchParcelOccupancy({
      lat: 32.77,
      lng: -96.8,
      lrid: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      owner: 'RUELAS SHERILYN',
      token: 'tok',
    })
    expect(result.ownerOccupied).toBe('No')
    expect(fetch).toHaveBeenCalledTimes(1)
    const url = String(fetch.mock.calls[0][0])
    expect(url).toContain('/api/parcel-occupancy?')
    expect(url).toContain('owner=RUELAS+SHERILYN')
    expect(url).not.toContain('parcel-bbox')
  })
})
