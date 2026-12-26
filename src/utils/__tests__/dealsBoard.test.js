import { describe, it, expect } from 'vitest'
import { DEFAULT_DEAL_STATUSES } from '../dealStatuses'
import { groupDealsByStage, resolveDealBoardColumns } from '../dealsBoard'

describe('resolveDealBoardColumns', () => {
  it('uses dealStatuses when present', () => {
    const cols = resolveDealBoardColumns(DEFAULT_DEAL_STATUSES, [{ id: 'legacy', name: 'Legacy' }])
    expect(cols.map((c) => c.id)).toEqual(DEFAULT_DEAL_STATUSES.map((s) => s.id))
    expect(cols[0].name).toBe('Open')
  })

  it('falls back to pipeline columns', () => {
    const cols = resolveDealBoardColumns([], [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }])
    expect(cols.map((c) => c.id)).toEqual(['a', 'b'])
  })
})

describe('groupDealsByStage', () => {
  it('buckets deals by status', () => {
    const columns = resolveDealBoardColumns(DEFAULT_DEAL_STATUSES)
    const grouped = groupDealsByStage(
      [
        { id: '1', status: 'open' },
        { id: '2', status: 'pending' },
        { id: '3', status: 'pending' },
      ],
      columns,
    )
    expect(grouped.find((c) => c.id === 'open')?.deals.map((d) => d.id)).toEqual(['1'])
    expect(grouped.find((c) => c.id === 'pending')?.deals.map((d) => d.id)).toEqual(['2', '3'])
    expect(grouped.find((c) => c.id === 'closed')?.deals).toEqual([])
  })
})
