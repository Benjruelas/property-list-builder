import { describe, expect, it } from 'vitest'
import { pickPrimaryDealForLead } from '../deals'
import { isTerminalDealStatus } from '../dealStatuses'

describe('pickPrimaryDealForLead', () => {
  it('prefers the newest non-terminal deal', () => {
    const pipelines = [{
      id: 'p1',
      deals: [
        { id: 'won', leadId: 'l1', status: 'closed', updatedAt: 300 },
        { id: 'open', leadId: 'l1', status: 'pending', updatedAt: 200 },
        { id: 'older', leadId: 'l1', status: 'open', updatedAt: 100 },
      ],
    }]
    const primary = pickPrimaryDealForLead(pipelines, 'l1', { isTerminal: isTerminalDealStatus })
    expect(primary.id).toBe('open')
  })

  it('falls back to newest terminal deal when all are closed', () => {
    const pipelines = [{
      id: 'p1',
      deals: [
        { id: 'lost', leadId: 'l1', status: 'lost', updatedAt: 50 },
        { id: 'won', leadId: 'l1', status: 'closed', updatedAt: 90 },
      ],
    }]
    const primary = pickPrimaryDealForLead(pipelines, 'l1', { isTerminal: isTerminalDealStatus })
    expect(primary.id).toBe('won')
  })

  it('returns null when the lead has no deals', () => {
    expect(pickPrimaryDealForLead([{ id: 'p1', deals: [] }], 'l1')).toBeNull()
  })
})
