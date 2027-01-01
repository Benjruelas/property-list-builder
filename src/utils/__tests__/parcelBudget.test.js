import { beforeEach, describe, expect, it } from 'vitest'
import {
  handleParcelTileBudgetError,
  noteParcelBudget,
  parcelBudgetActive,
  PARCEL_UNAVAILABLE_MESSAGE,
  resetParcelBudgetClient,
  takeParcelBudgetNotice,
} from '../parcelBudget.js'

describe('parcel budget client pause', () => {
  beforeEach(() => {
    resetParcelBudgetClient()
  })

  it('notifies once and stays quiet while the cap is in effect', () => {
    const now = 1_000_000
    noteParcelBudget({ retryAfter: 120 }, now)
    expect(parcelBudgetActive(now + 1000)).toBe(true)
    expect(takeParcelBudgetNotice(now + 1000)).toBe(PARCEL_UNAVAILABLE_MESSAGE)
    expect(takeParcelBudgetNotice(now + 2000)).toBeNull()
    expect(parcelBudgetActive(now + 121_000)).toBe(false)
  })

  it('treats a parcel tile 429 as a pause and ignores other errors', () => {
    const now = 5_000
    expect(handleParcelTileBudgetError({ status: 500, url: '/api/tiles?z=14&x=1&y=2' }, now)).toBeNull()
    expect(parcelBudgetActive(now)).toBe(false)
    expect(handleParcelTileBudgetError({
      status: 429,
      url: '/api/tiles?z=14&x=1&y=2',
    }, now)).toBe(PARCEL_UNAVAILABLE_MESSAGE)
    expect(handleParcelTileBudgetError({
      status: 503,
      url: '/api/tiles?z=14&x=1&y=3',
    }, now + 10)).toBeNull()
    expect(parcelBudgetActive(now + 10)).toBe(true)
  })
})
