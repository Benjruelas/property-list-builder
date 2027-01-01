import { describe, expect, it } from 'vitest'
import { distanceMiles } from '../pathDistance.js'

describe('path distance', () => {
  it('keeps a short walk instead of rounding it to 0', () => {
    const miles = distanceMiles([
      { lat: 32.78, lng: -96.8 },
      { lat: 32.781, lng: -96.801 },
    ])
    expect(miles).toBeGreaterThan(0.05)
    expect(miles).toBeLessThan(0.15)
  })
})
