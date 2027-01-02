import { describe, expect, it } from 'vitest'
import { parcelBoundaryContrast, parcelBoundaryPaint } from '../parcelBoundaryPaint'

describe('parcelBoundaryPaint', () => {
  it('keeps satellite parcel color and opacity unchanged across themes', () => {
    for (const uiTheme of ['light', 'dark', 'glass']) {
      expect(parcelBoundaryPaint({
        color: '#2563eb',
        opacity: 80,
        mapStyle: 'satellite',
        uiTheme,
      })).toEqual({ color: '#2563eb', opacity: 80 })
    }
  })

  it('raises default blue parcel contrast on street dark and glass', () => {
    const dark = parcelBoundaryPaint({
      color: '#2563eb',
      opacity: 80,
      mapStyle: 'street',
      uiTheme: 'dark',
    })
    const glass = parcelBoundaryPaint({
      color: '#2563eb',
      opacity: 80,
      mapStyle: 'street',
      uiTheme: 'glass',
    })
    expect(parcelBoundaryContrast(dark, '#0c0c0c')).toBeGreaterThanOrEqual(3)
    expect(parcelBoundaryContrast(glass, '#121826')).toBeGreaterThanOrEqual(3)
    expect(dark.opacity).toBeGreaterThan(80)
    expect(glass.opacity).toBeGreaterThan(80)
  })

  it('leaves street-light parcel paint unchanged', () => {
    expect(parcelBoundaryPaint({
      color: '#2563eb',
      opacity: 80,
      mapStyle: 'street',
      uiTheme: 'light',
    })).toEqual({ color: '#2563eb', opacity: 80 })
  })
})
