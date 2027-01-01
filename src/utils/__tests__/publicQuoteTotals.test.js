import { describe, expect, it } from 'vitest'
import { computeQuoteTotals, lineForPublicTotals } from '../quoteMath'

describe('public quote totals', () => {
  it('keeps a priced line when the public payload has no cost or override flag', () => {
    const line = lineForPublicTotals({
      id: 'qli_1',
      name: 'Roof',
      quantity: 1,
      unitPrice: 9500,
      amount: 9500,
    })
    const totals = computeQuoteTotals([line], 8.25)
    expect(totals.subtotal).toBe(9500)
    expect(totals.total).toBe(10283.75)
  })
})
