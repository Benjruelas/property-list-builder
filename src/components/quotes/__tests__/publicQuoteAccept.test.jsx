/**
 * @vitest-environment jsdom
 */
import React from 'react'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function ensureMemoryStorage(name) {
  const current = globalThis[name]
  if (current && typeof current.getItem === 'function' && typeof current.removeItem === 'function') return
  const store = new Map()
  globalThis[name] = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) },
    clear: () => { store.clear() },
  }
}

ensureMemoryStorage('localStorage')

vi.mock('../../../utils/quotes', () => ({
  fetchPublicQuote: vi.fn(),
  respondToPublicQuote: vi.fn(),
  createQuoteCheckout: vi.fn(),
}))

vi.mock('@/utils/clientPreview', () => ({
  shouldShowOwnerPreviewBack: () => false,
}))

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ getToken: async () => null }),
}))

vi.mock('../../shared/PublicPdfDownload', () => ({ PublicPdfDownload: () => null }))
vi.mock('../../shared/GoogleReviewsBlock', () => ({ GoogleReviewsBlock: () => null }))
vi.mock('../../shared/PublicOwnerPreviewBackBar', () => ({ PublicOwnerPreviewBackBar: () => null }))
vi.mock('../../shared/PublicDocumentLoading', () => ({ PublicDocumentLoading: () => null }))
vi.mock('../../ui/toast', () => ({ showToast: vi.fn() }))

import { fetchPublicQuote, respondToPublicQuote } from '../../../utils/quotes'
import { PublicQuotePage } from '../PublicQuotePage'

const quote = {
  title: 'Roof',
  status: 'sent',
  preview: false,
  expired: false,
  taxRate: 0,
  discountAmount: 25,
  total: 225,
  lineItems: [{ id: 'a', name: 'Shingles', quantity: 1, unitPrice: 250, amount: 250 }],
  notices: [{
    id: 'cancellation-form',
    title: 'Notice of Cancellation',
    body: 'to QA Roofing LLC, at 100 Congress, Austin, TX 78701, NOT LATER THAN MIDNIGHT OF the third business day after the date of this transaction',
  }],
  business: {
    address: '100 Congress, Austin, TX 78701',
    phone: '512-555-0100',
    licenseNumber: 'ROC-9',
  },
  branding: {
    businessName: 'QA Roofing LLC',
    senderName: 'Alex',
    senderEmail: 'alex@qa.test',
  },
}

describe('public quote acceptance', () => {
  beforeEach(() => {
    fetchPublicQuote.mockResolvedValue(quote)
    respondToPublicQuote.mockReset()
    Element.prototype.scrollIntoView = vi.fn()
  })

  afterEach(() => {
    cleanup()
  })

  it('keeps Accept disabled until the typed name and consent are both present', async () => {
    const { getByText, getAllByText, getByPlaceholderText, queryByRole } = render(
      <PublicQuotePage token="public-token" />,
    )
    await waitFor(() => expect(getAllByText('100 Congress, Austin, TX 78701').length).toBeGreaterThan(0))
    const accept = () => getByText(/^Accept /).closest('button')
    expect(accept().disabled).toBe(true)

    fireEvent.click(document.getElementById('public-quote-legal-consent'))
    expect(accept().disabled).toBe(true)
    fireEvent.change(getByPlaceholderText('First and last name'), { target: { value: '12' } })
    expect(accept().disabled).toBe(true)

    fireEvent.change(getByPlaceholderText('First and last name'), { target: { value: 'QA Client R6' } })
    expect(accept().disabled).toBe(false)
    respondToPublicQuote.mockResolvedValue({ quote: { status: 'accepted' }, status: 'accepted' })
    fireEvent.click(accept())
    await waitFor(() => expect(respondToPublicQuote).toHaveBeenCalled())
    expect(respondToPublicQuote.mock.calls[0][1].signerName).toBe('QA Client R6')
    expect(queryByRole('alert')).toBeNull()
  })
})
