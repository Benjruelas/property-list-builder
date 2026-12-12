import { describe, expect, it } from 'vitest'
import {
  coerceDealStatus,
  isLegacyDealColumnId,
  isTerminalDealStatus,
  normalizeDealStatuses,
} from '../dealStatuses.js'

describe('coerceDealStatus', () => {
  const allowed = new Set(['open', 'pending', 'closed', 'lost'])

  it('keeps allowed statuses', () => {
    expect(coerceDealStatus('pending', allowed)).toBe('pending')
    expect(coerceDealStatus('lost', allowed)).toBe('lost')
  })

  it('maps legacy col-N and empty values to fallback', () => {
    expect(coerceDealStatus('col-0', allowed, 'open')).toBe('open')
    expect(coerceDealStatus('', allowed, 'open')).toBe('open')
    expect(coerceDealStatus(null, allowed, 'open')).toBe('open')
  })

  it('returns null for unknown non-legacy statuses', () => {
    expect(coerceDealStatus('won', allowed, 'open')).toBeNull()
  })
})

describe('isLegacyDealColumnId', () => {
  it('matches col-N only', () => {
    expect(isLegacyDealColumnId('col-0')).toBe(true)
    expect(isLegacyDealColumnId('open')).toBe(false)
  })
})

describe('normalizeDealStatuses', () => {
  it('injects lost and relabels Closed to Won', () => {
    const result = normalizeDealStatuses([
      { id: 'open', label: 'Open' },
      { id: 'closed', label: 'Closed' },
    ])
    expect(result.map((s) => s.id)).toEqual(['open', 'closed', 'lost'])
    expect(result.find((s) => s.id === 'closed')?.label).toBe('Won')
    expect(isTerminalDealStatus('lost')).toBe(true)
  })
})
