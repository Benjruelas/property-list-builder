import { describe, expect, it, vi } from 'vitest'
import { resolveTapOccupancy, tapOccupancyPlan } from '../tapOccupancy'

const LRID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

describe('tap occupancy', () => {
  it('shows a business tile as likely absentee with no lookup', async () => {
    const fetchOccupancy = vi.fn()
    const result = await resolveTapOccupancy({
      properties: { OWNER_TYPE: 'BUSINESS', OWNER_NAME: 'Acme LLC', SITUS_ADDR: '1 Main St' },
      lrid: LRID,
    }, fetchOccupancy)
    expect(result).toMatchObject({
      action: 'local',
      ownerOccupied: 'No',
      occupancyLabel: 'Likely absentee',
      lookedUp: false,
    })
    expect(fetchOccupancy).not.toHaveBeenCalled()
  })

  it('does not look up a parcel already known this session', async () => {
    const fetchOccupancy = vi.fn()
    const known = new Map([[LRID, 1]])
    const result = await resolveTapOccupancy({
      properties: { OWNER_NAME: 'Ada', SITUS_ADDR: '1 Main St' },
      lrid: LRID,
      known,
    }, fetchOccupancy)
    expect(result).toMatchObject({ action: 'session', ownerOccupied: 'Yes', lookedUp: false })
    expect(fetchOccupancy).not.toHaveBeenCalled()
  })

  it('looks up an unknown parcel exactly once', async () => {
    const fetchOccupancy = vi.fn(async () => ({ ownerOccupied: 'No', limitReached: false }))
    const input = {
      properties: { OWNER_NAME: 'Ada', SITUS_ADDR: '1 Main St' },
      lrid: LRID,
      known: new Map(),
    }
    const result = await resolveTapOccupancy(input, fetchOccupancy)
    expect(result.lookedUp).toBe(true)
    expect(result.ownerOccupied).toBe('No')
    expect(fetchOccupancy).toHaveBeenCalledTimes(1)
    expect(tapOccupancyPlan(input).action).toBe('lookup')
  })
})
