import { describe, expect, it } from 'vitest'
import { placeParcelPopup } from '../placeParcelPopup'

const bar = { left: 312, right: 378, top: 270, bottom: 573 }
const office = { left: 296, right: 378, top: 750, bottom: 832 }

describe('placeParcelPopup', () => {
  it('stays centered on the parcel when the card is above the side bar', () => {
    const placed = placeParcelPopup({
      anchorX: 195,
      anchorY: 250,
      width: 248,
      height: 100,
      viewportWidth: 390,
      viewportHeight: 844,
      searchBottom: 0,
      blockers: [bar, office],
    })
    expect(placed.left).toBeCloseTo(195 - 124, 0)
    expect(placed.top).toBeCloseTo(250 - 100 - 40, 0)
  })

  it('nudges left when the card would cover the right tool bar', () => {
    const placed = placeParcelPopup({
      anchorX: 280,
      anchorY: 480,
      width: 248,
      height: 196,
      viewportWidth: 390,
      viewportHeight: 844,
      searchBottom: 0,
      blockers: [bar, office],
    })
    expect(placed.left + 248).toBeLessThanOrEqual(bar.left - 10)
    expect(placed.left).toBeGreaterThanOrEqual(12)
  })

  it('nudges left when the card would cover Office', () => {
    const placed = placeParcelPopup({
      anchorX: 300,
      anchorY: 820,
      width: 248,
      height: 80,
      viewportWidth: 390,
      viewportHeight: 844,
      searchBottom: 0,
      blockers: [bar, office],
    })
    expect(placed.top + 80).toBeGreaterThan(office.top - 10)
    expect(placed.left + 248).toBeLessThanOrEqual(office.left - 10)
  })
})
