import { describe, expect, it } from 'vitest'
import {
  keepStoredDealFinances,
  redactDealPayload,
  redactPipelineAmounts,
  stripDealAmounts,
  viewerCanSeeDealAmounts,
} from '../dealAmountVisibility.js'

const team = {
  id: 'team_1',
  ownerId: 'owner-1',
  membersCanSeeDealAmounts: false,
  members: [
    { uid: 'owner-1', role: 'admin' },
    { uid: 'admin-2', role: 'admin' },
    { uid: 'hidden', role: 'member', features: { dealAmounts: false } },
    { uid: 'shown', role: 'member', features: { dealAmounts: true } },
  ],
}

const deal = {
  id: 'deal_1',
  title: 'Roof',
  payments: [{ id: 'p1', name: 'Deposit', amount: 4500, settled: true }],
  costs: [{ id: 'c1', name: 'Materials', amount: 1200, settled: false }],
}

describe('deal amount visibility', () => {
  it('hides amounts from a restricted member and shows them to admins', () => {
    expect(viewerCanSeeDealAmounts(team, 'hidden')).toBe(false)
    expect(viewerCanSeeDealAmounts(team, 'shown')).toBe(false)
    expect(viewerCanSeeDealAmounts(
      { ...team, membersCanSeeDealAmounts: true },
      'hidden',
    )).toBe(false)
    expect(viewerCanSeeDealAmounts(
      { ...team, membersCanSeeDealAmounts: true },
      'shown',
    )).toBe(true)
    expect(viewerCanSeeDealAmounts(team, 'owner-1')).toBe(true)
    expect(viewerCanSeeDealAmounts(team, 'admin-2')).toBe(true)
    expect(viewerCanSeeDealAmounts(null, 'solo')).toBe(true)
  })

  it('strips payment and cost amounts from the pipeline payload', () => {
    const redacted = redactPipelineAmounts({
      id: 'pipe_team_1',
      isTeamPipe: true,
      deals: [deal],
      leads: [{ id: 'legacy', payments: [{ id: 'p2', name: 'Old', amount: 80 }] }],
    })
    expect(redacted.deals[0].payments[0]).toEqual({ id: 'p1', name: 'Deposit', settled: true })
    expect(redacted.deals[0].costs[0].amount).toBeUndefined()
    expect(redacted.leads[0].payments[0].amount).toBeUndefined()
    expect(JSON.stringify(redacted)).not.toContain('4500')
    expect(JSON.stringify(redacted)).not.toContain('1200')
    expect(JSON.stringify(redacted)).not.toContain('80')
    expect(stripDealAmounts(deal).title).toBe('Roof')
  })

  it('strips deal amounts nested in a user-data payload', () => {
    const payload = redactDealPayload({
      dealPipelineLeads: [deal],
      note: 'keep',
    }, false)
    expect(payload.note).toBe('keep')
    expect(payload.dealPipelineLeads[0].payments[0].amount).toBeUndefined()
    expect(JSON.stringify(payload)).not.toContain('4500')
  })

  it('keeps stored amounts when a restricted member updates the deal', () => {
    const incoming = {
      ...deal,
      status: 'won',
      payments: [{ id: 'p1', name: 'Deposit', amount: 1, settled: true }],
      costs: [],
    }
    const kept = keepStoredDealFinances(incoming, deal)
    expect(kept.status).toBe('won')
    expect(kept.payments).toEqual(deal.payments)
    expect(kept.costs).toEqual(deal.costs)
  })

  it('does not accept amounts on a new deal from a restricted member', () => {
    const created = keepStoredDealFinances(deal, null)
    expect(created.payments[0].amount).toBeUndefined()
    expect(created.costs[0].amount).toBeUndefined()
  })
})
