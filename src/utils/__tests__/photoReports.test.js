import { describe, it, expect, vi, afterEach } from 'vitest'
import { getReportListDate, resolveReportShareUrl, ensureReportShareLink, nativeReportViewToken } from '../photoReports'
import { DEFAULT_PUBLIC_WEB_ORIGIN } from '../publicLinks'

describe('getReportListDate', () => {
  const base = {
    createdAt: '2026-01-01T10:00:00.000Z',
    sentAt: '2026-01-02T12:00:00.000Z',
    updatedAt: '2026-01-03T14:00:00.000Z',
    viewTracking: { lastViewedAt: '2026-01-04T16:00:00.000Z' },
  }

  it('uses createdAt for draft reports', () => {
    expect(getReportListDate({ ...base, status: 'draft' })).toBe(base.createdAt)
  })

  it('uses sentAt for sent reports', () => {
    expect(getReportListDate({ ...base, status: 'sent' })).toBe(base.sentAt)
  })

  it('uses lastViewedAt for viewed reports', () => {
    expect(getReportListDate({ ...base, status: 'viewed' })).toBe(base.viewTracking.lastViewedAt)
  })

  it('falls back when preferred field is missing', () => {
    expect(getReportListDate({ status: 'sent', createdAt: base.createdAt })).toBe(base.createdAt)
    expect(getReportListDate({
      status: 'viewed',
      sentAt: base.sentAt,
      createdAt: base.createdAt,
    })).toBe(base.sentAt)
    expect(getReportListDate({ status: 'draft', updatedAt: base.updatedAt })).toBe(base.updatedAt)
  })

  it('returns null for empty report', () => {
    expect(getReportListDate(null)).toBeNull()
    expect(getReportListDate({ status: 'draft' })).toBeNull()
  })
})

describe('resolveReportShareUrl', () => {
  it('rebuilds Capacitor and localhost share URLs on the public web origin', () => {
    expect(resolveReportShareUrl({
      publicUrl: 'capacitor://localhost/r/H3nQw8zK2p',
    })).toBe(`${DEFAULT_PUBLIC_WEB_ORIGIN}/r/H3nQw8zK2p`)
    expect(resolveReportShareUrl({
      token: 'H3nQw8zK2p',
    })).toBe(`${DEFAULT_PUBLIC_WEB_ORIGIN}/r/H3nQw8zK2p`)
  })

  it('returns empty when no token is present', () => {
    expect(resolveReportShareUrl({})).toBe('')
    expect(resolveReportShareUrl({ publicUrl: 'https://knockscout.app/settings' })).toBe('')
  })

  it('does not open a native overlay in web tests', () => {
    expect(nativeReportViewToken('https://knockscout.app/r/H3nQw8zK2p')).toBe('')
  })
})

describe('ensureReportShareLink', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the canonical client share URL from generateOnly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ publicUrl: 'capacitor://localhost/r/H3nQw8zK2p', token: 'H3nQw8zK2p' }),
    })))
    const url = await ensureReportShareLink(async () => 'auth', 'preport_1')
    expect(url).toBe(`${DEFAULT_PUBLIC_WEB_ORIGIN}/r/H3nQw8zK2p`)
  })
})
