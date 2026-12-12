/**
 * @vitest-environment jsdom
 */
import React from 'react'
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function ensureMemoryStorage(name) {
  const current = globalThis[name]
  if (current && typeof current.getItem === 'function' && typeof current.removeItem === 'function') {
    return
  }
  const store = new Map()
  globalThis[name] = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) },
    clear: () => { store.clear() },
  }
}

ensureMemoryStorage('localStorage')

vi.mock('../../../utils/photoReports', () => ({
  fetchPublicReport: vi.fn(async () => ({
    report: { title: 'Test report', sections: [] },
    branding: null,
    lead: { address: '1 Main St' },
  })),
}))

vi.mock('@/utils/clientPreview', () => ({
  shouldShowOwnerPreviewBack: () => false,
}))

vi.mock('../../shared/PublicPdfDownload', () => ({ PublicPdfDownload: () => null }))
vi.mock('../../quotes/QuoteBrandHeader', () => ({ QuoteBrandHeader: () => null }))
vi.mock('../../shared/GoogleReviewsBlock', () => ({ GoogleReviewsBlock: () => null }))
vi.mock('../../forms/PublicFormBrand', () => ({ PublicFormBrandBar: () => <div /> }))
vi.mock('../../shared/PublicOwnerPreviewBackBar', () => ({ PublicOwnerPreviewBackBar: () => null }))
vi.mock('../../ui/FilePreviewOverlay', () => ({ FilePreviewOverlay: () => null }))
vi.mock('../../legal/LegalFooterLinks', () => ({ LegalFooterLinks: () => null }))

import { fetchPublicReport } from '../../../utils/photoReports'
import { PublicReportPage } from '../PublicReportPage'

describe('PublicReportPage theme', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/')
    localStorage.setItem('app_settings', JSON.stringify({ uiTheme: 'dark' }))
    document.documentElement.dataset.uiTheme = 'dark'
    document.documentElement.style.background = ''
    fetchPublicReport.mockClear()
  })

  afterEach(() => {
    cleanup()
    localStorage.removeItem('app_settings')
    document.documentElement.removeAttribute('data-ui-theme')
    document.documentElement.style.background = ''
  })

  it('does not flip the CRM theme when opened as an in-app overlay', () => {
    const { unmount } = render(
      <PublicReportPage token="abc123" onClose={() => {}} />,
    )

    expect(document.documentElement.dataset.uiTheme).toBe('dark')
    unmount()
    expect(document.documentElement.dataset.uiTheme).toBe('dark')
  })

  it('does not refetch when the overlay onClose identity changes', async () => {
    const { rerender } = render(
      <PublicReportPage token="abc123" onClose={() => {}} />,
    )
    await waitFor(() => expect(fetchPublicReport).toHaveBeenCalledTimes(1))

    rerender(<PublicReportPage token="abc123" onClose={() => {}} />)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetchPublicReport).toHaveBeenCalledTimes(1)
  })

  it('uses a compact close bar instead of the public page brand header', async () => {
    const { container } = render(
      <PublicReportPage token="abc123" onClose={() => {}} />,
    )
    await waitFor(() => expect(container.querySelector('.public-report-app-bar')).toBeTruthy())
    expect(container.querySelector('.quote-brand-header--page')).toBeNull()
    expect(container.querySelector('.public-form-brand-bar--page')).toBeNull()
  })
})
