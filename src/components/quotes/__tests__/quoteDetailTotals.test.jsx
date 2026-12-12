/**
 * @vitest-environment jsdom
 */
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QuoteLineItemsEditor } from '../QuoteLineItemsEditor'
import { formatQuoteNumber } from '../../../utils/quoteMath'

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ getToken: async () => 'token', currentUser: null }),
}))

vi.mock('@/utils/quoteProfileWarning', () => ({
  confirmBusinessProfileBeforeShare: async () => true,
}))

import { QuoteDetails } from '../QuoteDetails'

afterEach(() => {
  cleanup()
})

describe('quote detail totals', () => {
  it('uses the discounted total and shows the quote number', () => {
    const quote = {
      id: 'quote_XC1X0X',
      title: 'Roof',
      status: 'sent',
      createdAt: '2026-12-12T15:00:00.000Z',
      quoteNumber: 'Q-20261212-XC1X0X',
      taxRate: 0,
      discountAmount: 25,
      lineItems: [{
        id: 'line-1',
        name: 'Shingles',
        quantity: 1,
        unitPrice: 250,
        amount: 250,
        priceOverridden: true,
      }],
    }

    const { container } = render(
      <QuoteLineItemsEditor
        lineItems={quote.lineItems}
        taxRate={0}
        readOnly
        showProfit={false}
        discountAmount={25}
      />,
    )
    expect(container.textContent).toContain('Discount')
    expect(container.textContent).toContain('225.00')

    render(
      <QuoteDetails quote={quote} open onClose={() => {}} />,
    )
    expect(screen.getByText('Q-20261212-XC1X0X')).toBeTruthy()
    expect(screen.getAllByText(/225\.00/).length).toBeGreaterThan(0)
    expect(formatQuoteNumber({ id: 'abcXC1X0X', createdAt: '2026-12-12T00:00:00.000Z' })).toBe('Q-20261212-XC1X0X')
  })
})
