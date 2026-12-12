import { describe, expect, it } from 'vitest'
import { STATUS_COLOR_PALETTE } from '@/utils/statusColorPalette'
import { LEAD_STATUS_TOKEN_HEX } from '@/utils/leadStatusMapColors'
import { statusFilterChipStyle } from '../StatusFilterChip'

describe('statusFilterChipStyle', () => {
  it('stays unstyled (neutral) until selected', () => {
    expect(statusFilterChipStyle(STATUS_COLOR_PALETTE[5], false)).toBeUndefined()
  })

  it('uses the same purple token as badges/map when selected', () => {
    const style = statusFilterChipStyle(STATUS_COLOR_PALETTE[5], true)
    expect(style.color).toBe(LEAD_STATUS_TOKEN_HEX.purple)
    expect(style.backgroundColor).toContain(LEAD_STATUS_TOKEN_HEX.purple)
  })
})
