import { describe, expect, it } from 'vitest'
import {
  formatHourLabel,
  formatSchedulePeriodLabel,
  timeOfDayFraction,
} from '../../utils/schedulePanelUtils'

describe('schedule panel labels', () => {
  it('uses readable hour labels', () => {
    expect(formatHourLabel(0)).toBe('12 AM')
    expect(formatHourLabel(9)).toBe('9 AM')
    expect(formatHourLabel(12)).toBe('12 PM')
    expect(formatHourLabel(17)).toBe('5 PM')
  })

  it('uses readable day and week period labels', () => {
    expect(formatSchedulePeriodLabel('day', {
      dayViewDate: new Date(2026, 9, 13),
    })).toBe('Tuesday, Oct 13')

    const weekDays = Array.from({ length: 7 }, (_, i) => new Date(2026, 9, 11 + i))
    expect(formatSchedulePeriodLabel('week', { weekDays })).toBe('Oct 11 – 17')
  })

  it('maps clock time onto the 24-hour grid', () => {
    expect(timeOfDayFraction(new Date(2026, 9, 13, 0, 0))).toBe(0)
    expect(timeOfDayFraction(new Date(2026, 9, 13, 12, 0))).toBe(0.5)
    expect(timeOfDayFraction(new Date(2026, 9, 13, 18, 0))).toBe(0.75)
  })
})
