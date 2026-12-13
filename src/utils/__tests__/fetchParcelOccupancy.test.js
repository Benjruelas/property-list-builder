import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../apiBase', () => ({
  resolveApiUrl: (url) => url,
}))

import { fetchViewportOccupancy } from '../fetchParcelOccupancy.js'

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
})
