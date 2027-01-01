import { describe, expect, it } from 'vitest'
import { computeQuoteTotals, quoteLineError, quoteTaxError, validateQuoteInput } from '../quoteMath.js'

describe('quote line pricing', () => {
  it('keeps an explicit unitPrice when unitCost is omitted', () => {
    const totals = computeQuoteTotals([{ name: 'Roof', quantity: 1, unitPrice: 250 }])
    expect(totals.lineItems[0].unitPrice).toBe(250)
    expect(totals.lineItems[0].amount).toBe(250)
    expect(totals.total).toBe(250)
  })

  it('rejects unbounded or non-numeric line values', () => {
    expect(validateQuoteInput({ lineItems: [{ name: 'A', quantity: 1e9, unitCost: 1e6 }] })).toMatch(/out of range/)
    expect(quoteLineError({ quantity: 'abc', unitCost: 10 })).toMatch(/number/)
    expect(quoteLineError({ quantity: 1, unitCost: -5 })).toMatch(/negative/)
    expect(quoteTaxError(0)).toBeNull()
    expect(quoteTaxError(99.99)).toBeNull()
    expect(quoteTaxError(100)).toMatch(/Tax rate/)
    expect(quoteTaxError(250)).toMatch(/Tax rate/)
  })
})
