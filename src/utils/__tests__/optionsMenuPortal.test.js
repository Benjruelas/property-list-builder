/** @vitest-environment jsdom */
import { describe, it, expect } from 'vitest'
import { getPanelFilterMenuWidth, computeFilterMenuPosition } from '../optionsMenuPortal'

describe('getPanelFilterMenuWidth', () => {
  it('uses nearly full width on phone', () => {
    expect(getPanelFilterMenuWidth(390)).toBe(366)
  })

  it('caps width on desktop', () => {
    expect(getPanelFilterMenuWidth(1280)).toBe(360)
  })
})

describe('computeFilterMenuPosition', () => {
  it('centers a phone-width menu in the side padding', () => {
    const trigger = {
      getBoundingClientRect: () => ({ top: 80, bottom: 116, left: 300, right: 336, width: 36, height: 36 }),
    }
    const prevInnerWidth = window.innerWidth
    const prevInnerHeight = window.innerHeight
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    const pos = computeFilterMenuPosition(trigger, null, 366)
    expect(pos.width).toBe(366)
    expect(pos.left).toBeCloseTo((390 - 366) / 2, 5)
    expect(pos.top).toBeGreaterThanOrEqual(8)
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevInnerWidth })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: prevInnerHeight })
  })
})
