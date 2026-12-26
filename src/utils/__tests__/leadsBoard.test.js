import { describe, it, expect } from 'vitest'
import { DEFAULT_LEAD_STATUSES } from '../leadStatuses'
import { canMoveLeadToStatus, groupLeadsByStatus } from '../leadsBoard'

describe('groupLeadsByStatus', () => {
  it('buckets leads into registry status columns', () => {
    const leads = [
      { id: 'a', status: 'new' },
      { id: 'b', status: 'contacted' },
      { id: 'c', status: 'contacted' },
      { id: 'd', status: 'qualified' },
    ]
    const columns = groupLeadsByStatus(leads, DEFAULT_LEAD_STATUSES, new Map())
    expect(columns.map((c) => c.id)).toEqual(DEFAULT_LEAD_STATUSES.map((s) => s.id))
    expect(columns.find((c) => c.id === 'new')?.leads.map((l) => l.id)).toEqual(['a'])
    expect(columns.find((c) => c.id === 'contacted')?.leads.map((l) => l.id)).toEqual(['b', 'c'])
    expect(columns.find((c) => c.id === 'qualified')?.leads.map((l) => l.id)).toEqual(['d'])
    expect(columns.find((c) => c.id === 'converted')?.leads).toEqual([])
  })

  it('infers converted from deal count when status is unknown', () => {
    const leads = [{ id: 'x', status: 'legacy_won' }]
    const columns = groupLeadsByStatus(leads, DEFAULT_LEAD_STATUSES, new Map([['x', 2]]))
    expect(columns.find((c) => c.id === 'converted')?.leads.map((l) => l.id)).toEqual(['x'])
  })
})

describe('canMoveLeadToStatus', () => {
  it('blocks converted without deals', () => {
    expect(canMoveLeadToStatus({ id: '1' }, 'converted', 0)).toBe(false)
    expect(canMoveLeadToStatus({ id: '1' }, 'converted', 1)).toBe(true)
  })

  it('allows other statuses', () => {
    expect(canMoveLeadToStatus({ id: '1' }, 'contacted', 0)).toBe(true)
    expect(canMoveLeadToStatus({ id: '1' }, 'lost', 0)).toBe(true)
  })
})
