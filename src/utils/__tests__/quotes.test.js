import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  getQuoteListDate,
  buildQuoteRecipientActivity,
  resolveQuoteShareUrl,
  ensureQuoteShareLink,
  nativeQuoteViewToken,
  fetchPublicQuote,
} from '../quotes'
import { DEFAULT_PUBLIC_WEB_ORIGIN } from '../publicLinks'

describe('getQuoteListDate', () => {
  const base = {
    createdAt: '2026-01-01T10:00:00.000Z',
    sentAt: '2026-01-02T12:00:00.000Z',
    updatedAt: '2026-01-03T14:00:00.000Z',
    viewTracking: { lastViewedAt: '2026-01-04T16:00:00.000Z' },
    clientResponse: { respondedAt: '2026-01-05T18:00:00.000Z', action: 'accept' },
    paidAt: '2026-01-06T20:00:00.000Z',
  }

  it('uses createdAt for draft quotes', () => {
    expect(getQuoteListDate({ ...base, status: 'draft' })).toBe(base.createdAt)
  })

  it('uses sentAt for sent quotes', () => {
    expect(getQuoteListDate({ ...base, status: 'sent' })).toBe(base.sentAt)
  })

  it('uses lastViewedAt for viewed quotes', () => {
    expect(getQuoteListDate({ ...base, status: 'viewed' })).toBe(base.viewTracking.lastViewedAt)
  })

  it('uses respondedAt for accepted, declined, and edit-requested quotes', () => {
    expect(getQuoteListDate({ ...base, status: 'accepted' })).toBe(base.clientResponse.respondedAt)
    expect(getQuoteListDate({ ...base, status: 'declined' })).toBe(base.clientResponse.respondedAt)
    expect(getQuoteListDate({ ...base, status: 'change_requested' })).toBe(base.clientResponse.respondedAt)
  })

  it('uses paidAt for paid quotes', () => {
    expect(getQuoteListDate({ ...base, status: 'paid' })).toBe(base.paidAt)
  })

  it('returns null for empty quote', () => {
    expect(getQuoteListDate(null)).toBeNull()
    expect(getQuoteListDate({ status: 'draft' })).toBeNull()
  })
})

describe('buildQuoteRecipientActivity', () => {
  it('returns empty recipient events for a draft', () => {
    expect(buildQuoteRecipientActivity({ status: 'draft' })).toEqual({
      sentAt: null,
      openedAt: null,
      lastOpenedAt: null,
      viewCount: 0,
      acceptedAt: null,
      declinedAt: null,
      editsRequestedAt: null,
      responseMessage: '',
      consentAcceptedAt: null,
      consentVersion: null,
      paidAt: null,
    })
  })

  it('maps opened, accepted, declined, and edit-requested timestamps', () => {
    const opened = buildQuoteRecipientActivity({
      sentAt: '2026-01-02T12:00:00.000Z',
      viewTracking: {
        firstViewedAt: '2026-01-03T09:00:00.000Z',
        lastViewedAt: '2026-01-03T11:00:00.000Z',
        viewCount: 2,
      },
    })
    expect(opened.openedAt).toBe('2026-01-03T09:00:00.000Z')
    expect(opened.viewCount).toBe(2)

    expect(buildQuoteRecipientActivity({
      clientResponse: {
        action: 'accept',
        respondedAt: '2026-01-04T10:00:00.000Z',
        consent: { acceptedAt: '2026-01-04T10:00:00.000Z', version: '2026-08-22' },
      },
    })).toMatchObject({
      acceptedAt: '2026-01-04T10:00:00.000Z',
      consentAcceptedAt: '2026-01-04T10:00:00.000Z',
      consentVersion: '2026-08-22',
    })

    expect(buildQuoteRecipientActivity({
      clientResponse: { action: 'decline', respondedAt: '2026-01-04T10:00:00.000Z', message: 'Too high' },
    })).toMatchObject({
      declinedAt: '2026-01-04T10:00:00.000Z',
      responseMessage: 'Too high',
    })

    expect(buildQuoteRecipientActivity({
      clientResponse: { action: 'request_change', respondedAt: '2026-01-04T10:00:00.000Z', message: 'Add gutters' },
    })).toMatchObject({
      editsRequestedAt: '2026-01-04T10:00:00.000Z',
      responseMessage: 'Add gutters',
    })
  })
})

describe('resolveQuoteShareUrl', () => {
  it('rebuilds Capacitor and localhost share URLs on the public web origin', () => {
    expect(resolveQuoteShareUrl({
      publicUrl: 'capacitor://localhost/q/Ab3xK9mP2r',
    })).toBe(`${DEFAULT_PUBLIC_WEB_ORIGIN}/q/Ab3xK9mP2r`)
    expect(resolveQuoteShareUrl({
      quoteLink: 'https://localhost/q/Ab3xK9mP2r',
    })).toBe(`${DEFAULT_PUBLIC_WEB_ORIGIN}/q/Ab3xK9mP2r`)
    expect(resolveQuoteShareUrl({
      token: 'Ab3xK9mP2r',
    })).toBe(`${DEFAULT_PUBLIC_WEB_ORIGIN}/q/Ab3xK9mP2r`)
  })

  it('returns empty when no token is present', () => {
    expect(resolveQuoteShareUrl({})).toBe('')
    expect(resolveQuoteShareUrl({ publicUrl: 'https://knockscout.app/settings' })).toBe('')
  })

  it('does not open a native overlay in web tests', () => {
    expect(nativeQuoteViewToken('https://knockscout.app/q/Ab3xK9mP2r')).toBe('')
  })
})

describe('fetchPublicQuote', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends the owner bearer token so owner views are not recorded', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ title: 'Quote', status: 'draft' }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    await fetchPublicQuote('tok123', { getToken: async () => 'owner-auth' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/public-quote?token=tok123',
      expect.objectContaining({
        headers: { Authorization: 'Bearer owner-auth' },
      }),
    )
  })
})

describe('ensureQuoteShareLink', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the canonical client share URL from generateOnly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ quoteLink: 'capacitor://localhost/q/Ab3xK9mP2r', token: 'Ab3xK9mP2r' }),
    })))
    const url = await ensureQuoteShareLink(async () => 'auth', 'quote_1')
    expect(url).toBe(`${DEFAULT_PUBLIC_WEB_ORIGIN}/q/Ab3xK9mP2r`)
  })

  it('reuses an existing publicToken without calling quotes-send', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const url = await ensureQuoteShareLink(async () => 'auth', 'quote_1', 'Ab3xK9mP2rExisting')
    expect(url).toBe(`${DEFAULT_PUBLIC_WEB_ORIGIN}/q/Ab3xK9mP2rExisting`)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
