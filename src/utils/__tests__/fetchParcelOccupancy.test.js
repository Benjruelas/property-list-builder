import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../apiBase', () => ({
  resolveApiUrl: (url) => url,
}))

import { clearOccupancyCache, fetchViewportOccupancy } from '../fetchParcelOccupancy.js'
import { resetParcelBudgetClient } from '../parcelBudget.js'

describe('fetchViewportOccupancy', () => {
  beforeEach(() => {
    clearOccupancyCache()
    resetParcelBudgetClient()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        occupancy: { 'lrid-9': { owneraddr: '9 Oak', homestead_exemption: 'Y' } },
      }),
    })))
  })

  it('requests quantized chunks once and skips a repeat of the same view', async () => {
    const bounds = { west: -96.8, south: 32.77, east: -96.798, north: 32.772, zoom: 18 }
    const first = await fetchViewportOccupancy(bounds)
    expect(first.fetched).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    const url = decodeURIComponent(String(fetch.mock.calls[0][0]))
    expect(url.startsWith('/api/parcel-bbox?tiles=16/')).toBe(true)
    expect(url).not.toContain('west=')

    const second = await fetchViewportOccupancy({ ...bounds, previousKey: first.key })
    expect(second.fetched).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('does not request parcels below the label zoom', async () => {
    const result = await fetchViewportOccupancy({
      west: -96.8,
      south: 32.77,
      east: -96.798,
      north: 32.772,
      zoom: 15,
    })
    expect(result.fetched).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('pauses occupancy after a cap response and does not refetch', async () => {
    const bounds = { west: -96.8, south: 32.77, east: -96.798, north: 32.772, zoom: 18 }
    fetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: { get: (name) => (name === 'Retry-After' ? '120' : null) },
      json: async () => ({
        error: 'Parcel data is temporarily unavailable.',
        code: 'parcel_budget',
        retryAfter: 120,
      }),
    })
    const first = await fetchViewportOccupancy(bounds)
    expect(first.unavailable).toBe(true)
    expect(first.fetched).toBe(false)
    const moved = { ...bounds, east: -96.79, previousKey: 'other-view' }
    const second = await fetchViewportOccupancy(moved)
    expect(second.unavailable).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
