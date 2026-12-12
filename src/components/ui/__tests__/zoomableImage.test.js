import { describe, expect, it } from 'vitest'
import {
  applyPinchScale,
  clampPan,
  clampScale,
  formatZoomLabel,
  isZoomed,
  MAX_SCALE,
  MIN_SCALE,
  shouldAllowGallerySwipe,
  stepZoomScale,
  touchDistance,
  translateForPinch,
  wheelScaleDelta,
} from '@/utils/zoomableImage'

describe('clampScale', () => {
  it('clamps between min and max scale', () => {
    expect(clampScale(0.5)).toBe(MIN_SCALE)
    expect(clampScale(2)).toBe(2)
    expect(clampScale(10)).toBe(MAX_SCALE)
  })
})

describe('isZoomed', () => {
  it('returns true only above threshold', () => {
    expect(isZoomed(1)).toBe(false)
    expect(isZoomed(1.02)).toBe(true)
  })
})

describe('shouldAllowGallerySwipe', () => {
  it('allows swipe with one finger at base scale', () => {
    expect(shouldAllowGallerySwipe({ scale: 1, touchCount: 1 })).toBe(true)
  })

  it('blocks swipe when zoomed or using multiple touches', () => {
    expect(shouldAllowGallerySwipe({ scale: 2, touchCount: 1 })).toBe(false)
    expect(shouldAllowGallerySwipe({ scale: 1, touchCount: 2 })).toBe(false)
  })
})

describe('touchDistance', () => {
  it('computes distance between two touch points', () => {
    const d = touchDistance(
      { clientX: 0, clientY: 0 },
      { clientX: 3, clientY: 4 },
    )
    expect(d).toBe(5)
  })
})

describe('applyPinchScale', () => {
  it('scales relative to pinch distance ratio', () => {
    expect(applyPinchScale({
      startScale: 1,
      startDistance: 100,
      currentDistance: 200,
    })).toBe(2)

    expect(applyPinchScale({
      startScale: 2,
      startDistance: 200,
      currentDistance: 100,
    })).toBe(1)
  })
})

describe('wheelScaleDelta', () => {
  it('zooms in on negative delta and out on positive delta', () => {
    expect(wheelScaleDelta(-1, 1)).toBeCloseTo(1.1)
    expect(wheelScaleDelta(1, 2)).toBeCloseTo(1.8)
  })
})

describe('translateForPinch', () => {
  it('keeps a point right of center under the fingers when zooming in', () => {
    expect(translateForPinch({
      startScale: 1,
      nextScale: 2,
      startTranslateX: 0,
      startTranslateY: 0,
      startOriginX: 50,
      startOriginY: 0,
    })).toEqual({ translateX: -50, translateY: 0 })
  })

  it('follows the pinch center as fingers move', () => {
    const result = translateForPinch({
      startScale: 1,
      nextScale: 1,
      startTranslateX: 0,
      startTranslateY: 0,
      startOriginX: 0,
      startOriginY: 0,
      currentOriginX: 20,
      currentOriginY: -10,
    })
    expect(result).toEqual({ translateX: 20, translateY: -10 })
  })
})

describe('stepZoomScale', () => {
  it('steps in and out and clamps at the edges', () => {
    expect(stepZoomScale(1, 1)).toBeCloseTo(1.25)
    expect(stepZoomScale(1, -1)).toBe(MIN_SCALE)
    expect(stepZoomScale(MAX_SCALE, 1)).toBe(MAX_SCALE)
  })
})

describe('formatZoomLabel', () => {
  it('formats whole and fractional zoom levels', () => {
    expect(formatZoomLabel(1)).toBe('1×')
    expect(formatZoomLabel(2.45)).toBe('2.5×')
  })
})

describe('clampPan', () => {
  it('resets pan at base scale', () => {
    expect(clampPan({
      translateX: 50,
      translateY: 50,
      scale: 1,
      containerWidth: 300,
      containerHeight: 300,
      imageWidth: 200,
      imageHeight: 200,
    })).toEqual({ translateX: 0, translateY: 0 })
  })

  it('clamps pan so the image cannot drift fully off-screen', () => {
    const result = clampPan({
      translateX: 500,
      translateY: -500,
      scale: 2,
      containerWidth: 300,
      containerHeight: 300,
      imageWidth: 200,
      imageHeight: 200,
    })

    expect(result.translateX).toBe(50)
    expect(result.translateY).toBe(-50)
  })
})
