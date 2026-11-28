import { describe, it, expect } from 'vitest'
import { shouldCancelInFlightParcelLookup } from '../parcelPopupRefresh'

describe('shouldCancelInFlightParcelLookup', () => {
  it('cancels when the user dismisses the popup', () => {
    expect(shouldCancelInFlightParcelLookup({
      previousParcelId: 'old',
      clickedParcelId: null,
      detailsOpen: false,
      inFlightId: null,
    })).toBe(true)
  })

  it('cancels a lookup left running for the popup that just closed', () => {
    expect(shouldCancelInFlightParcelLookup({
      previousParcelId: 'old',
      clickedParcelId: null,
      detailsOpen: false,
      inFlightId: 'old',
    })).toBe(true)
  })

  it('keeps the lookup a new click started while clearing the previous popup', () => {
    expect(shouldCancelInFlightParcelLookup({
      previousParcelId: 'old',
      clickedParcelId: null,
      detailsOpen: false,
      inFlightId: 'new',
    })).toBe(false)
  })

  it('does not cancel while parcel details stay open', () => {
    expect(shouldCancelInFlightParcelLookup({
      previousParcelId: 'old',
      clickedParcelId: null,
      detailsOpen: true,
      inFlightId: null,
    })).toBe(false)
  })

  it('does not cancel when no popup was open', () => {
    expect(shouldCancelInFlightParcelLookup({
      previousParcelId: null,
      clickedParcelId: null,
      detailsOpen: false,
      inFlightId: 'new',
    })).toBe(false)
  })
})
