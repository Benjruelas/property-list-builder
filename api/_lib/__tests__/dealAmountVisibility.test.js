import { describe, expect, it } from 'vitest'
import {
  isMoneyKey,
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

  it('strips every numeric money key on a deal, including dealValue', () => {
    const rich = {
      id: 'deal_rich',
      title: 'Roof',
      notes: 'keep me',
      status: 'open',
      createdAt: 1_700_000_000_000,
      photoCount: 4,
      dealValue: 18000,
      expectedValue: 17500,
      estimatedValue: 17000,
      contractValue: 16000,
      amount: 15000,
      value: 14000,
      price: 13000,
      total: 12000,
      profit: 1100,
      commission: 900,
      commissionAmount: 850,
      subtotal: 10000,
      taxAmount: 800,
      balance: 4000,
      deposit: 500,
      customFields: { roof_type: 'metal' },
      quotes: [{
        id: 'q1',
        title: 'Quote',
        total: 9900,
        subtotal: 9000,
        taxAmount: 900,
        lineItems: [{ id: 'li1', name: 'Shingles', quantity: 3, amount: 9000, unitPrice: 9 }],
      }],
      payments: [{ id: 'p1', name: 'Deposit', amount: 4500, settled: true }],
      costs: [{ id: 'c1', name: 'Materials', amount: 1200, settled: false }],
    }
    const listed = redactPipelineAmounts({ id: 'pipe_team_1', deals: [rich] })
    const byId = redactPipelineAmounts({ id: 'pipe_team_1', deals: [rich] })
    for (const pipeline of [listed, byId]) {
      expect(collectNumericMoneyKeys(pipeline)).toEqual([])
      expect(pipeline.deals[0].dealValue).toBeUndefined()
      expect(pipeline.deals[0].expectedValue).toBeUndefined()
      expect(pipeline.deals[0].total).toBeUndefined()
      expect(pipeline.deals[0].commission).toBeUndefined()
      expect(pipeline.deals[0].title).toBe('Roof')
      expect(pipeline.deals[0].notes).toBe('keep me')
      expect(pipeline.deals[0].createdAt).toBe(1_700_000_000_000)
      expect(pipeline.deals[0].photoCount).toBe(4)
      expect(pipeline.deals[0].customFields).toEqual({ roof_type: 'metal' })
      expect(pipeline.deals[0].payments[0]).toEqual({ id: 'p1', name: 'Deposit', settled: true })
      expect(pipeline.deals[0].quotes[0].title).toBe('Quote')
      expect(pipeline.deals[0].quotes[0].lineItems[0].quantity).toBe(3)
      expect(pipeline.deals[0].quotes[0].lineItems[0].name).toBe('Shingles')
      expect(JSON.stringify(pipeline)).not.toContain('18000')
      expect(JSON.stringify(pipeline)).not.toContain('4500')
    }
    expect(isMoneyKey('dealValue')).toBe(true)
    expect(isMoneyKey('expectedValue')).toBe(true)
    expect(isMoneyKey('commission')).toBe(true)
    expect(isMoneyKey('photoCount')).toBe(false)
    expect(isMoneyKey('createdAt')).toBe(false)
  })

  it('keeps the owner dealValue when a stripped pipeline is saved back', () => {
    const stored = {
      ...deal,
      dealValue: 18000,
      expectedValue: 17500,
      commission: 900,
      total: 18000,
      quotes: [{ id: 'q1', title: 'Quote', total: 9900 }],
    }
    const incoming = {
      ...stripDealAmounts(stored),
      status: 'won',
      title: 'Roof revised',
      payments: [{ id: 'p1', name: 'Deposit', amount: 1, settled: true }],
    }
    const kept = keepStoredDealFinances(incoming, stored)
    expect(kept.status).toBe('won')
    expect(kept.title).toBe('Roof revised')
    expect(kept.dealValue).toBe(18000)
    expect(kept.expectedValue).toBe(17500)
    expect(kept.commission).toBe(900)
    expect(kept.total).toBe(18000)
    expect(kept.quotes[0].total).toBe(9900)
    expect(kept.payments).toEqual(stored.payments)
    expect(kept.costs).toEqual(stored.costs)
  })
})

const REQUIRED_MONEY_KEYS = new Set([
  'dealValue', 'expectedValue', 'estimatedValue', 'contractValue',
  'amount', 'value', 'price', 'total', 'profit', 'commission', 'commissionAmount',
  'subtotal', 'taxAmount', 'balance', 'deposit', 'unitPrice',
])

function collectNumericMoneyKeys(node, found = []) {
  if (!node || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    node.forEach((item) => collectNumericMoneyKeys(item, found))
    return found
  }
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === 'number' && (isMoneyKey(key) || REQUIRED_MONEY_KEYS.has(key))) {
      found.push(key)
    } else if (value && typeof value === 'object') {
      collectNumericMoneyKeys(value, found)
    }
  }
  return found
}
