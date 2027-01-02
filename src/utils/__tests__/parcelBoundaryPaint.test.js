import { describe, expect, it } from 'vitest'
import { parcelBoundaryContrast, parcelBoundaryPaint, parcelCasingForBasemap } from '../parcelBoundaryPaint'
import { streetOverlaySurfaces } from '../../config/streetBasemapStyle'
import { crossingContrast, MIN_CROSSING_CONTRAST } from '../overlayCrossing'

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

  it('raises street-light parcel opacity and leaves satellite paint unchanged', () => {
    expect(parcelBoundaryPaint({
      color: '#2563eb',
      opacity: 80,
      mapStyle: 'street',
      uiTheme: 'light',
    })).toEqual({ color: '#2563eb', opacity: 100 })
  })

  it('keeps street parcel casings at least 3:1 against every surface they cross', () => {
    for (const uiTheme of ['light', 'dark', 'glass']) {
      const paint = parcelBoundaryPaint({
        color: '#2563eb',
        opacity: 80,
        mapStyle: 'street',
        uiTheme,
      })
      const casing = parcelCasingForBasemap({ mapStyle: 'street', uiTheme })
      expect(casing?.outer).toBeTruthy()
      expect(casing?.inner).toBeTruthy()
      for (const surface of streetOverlaySurfaces(uiTheme)) {
        expect(crossingContrast(paint.color, casing, surface)).toBeGreaterThanOrEqual(MIN_CROSSING_CONTRAST)
      }
    }
    expect(parcelCasingForBasemap({ mapStyle: 'satellite', uiTheme: 'light' })).toBeNull()
  })
})
