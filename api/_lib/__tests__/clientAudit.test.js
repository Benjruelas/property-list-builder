import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyOwnerCommercialEdit,
  normalizeSignerName,
  quoteValidUntilExpired,
  serverAcceptanceConsent,
} from '../quoteAcceptance.js'
import { quoteDiscountAmount } from '../quoteMath.js'
import { missingQuoteProfileFields, texasNoticesForQuote } from '../../../shared/complianceNotices.js'
import { publicBusinessCard } from '../businessProfile.js'
import { buildQuoteDocumentHtml, buildReportDocumentHtml } from '../publicDocumentHtml.js'

const state = vi.hoisted(() => ({
  invites: [],
  submissions: [],
  failSave: false,
  send: vi.fn(async () => ({ error: { message: 'quota exceeded' } })),
}))

vi.mock('resend', () => ({
  Resend: class {
    constructor() {
      this.emails = { send: (...args) => state.send(...args) }
    }
  },
}))

vi.mock('../formInvites.js', () => ({
  findInviteByToken: async (token) => {
    const invite = state.invites.find((row) => row.token === token)
    if (!invite) return { invite: null, error: 'not_found' }
    if (invite.status === 'submitted') return { invite, error: 'submitted' }
    return { invite, error: null }
  },
  markInviteSubmitted: async (token) => {
    const invite = state.invites.find((row) => row.token === token)
    if (!invite) return { ok: false, reason: 'not_found' }
    if (invite.status === 'submitted') return { ok: false, reason: 'submitted' }
    invite.status = 'submitted'
    return { ok: true, invite }
  },
  recordInviteView: async () => {},
  getAllTemplates: async () => [{ id: 'tmpl_1', name: 'Intake', ownerId: 'owner-1', ownerEmail: 'owner@example.com' }],
  appendSubmission: async (submission) => {
    if (state.failSave) return false
    state.submissions.push(submission)
    return true
  },
  getAllSubmissions: async () => state.submissions,
  saveAllSubmissions: async (rows) => {
    state.submissions.splice(0, state.submissions.length, ...rows)
  },
  isValidEmail: (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '')),
  escapeHtml: (value) => String(value ?? ''),
  sanitizeFilename: (value) => String(value || 'form'),
  mergeInviteValues: (_invite, values) => values || {},
}))

vi.mock('../rateLimit.js', () => ({
  enforceIpRateLimit: async () => {},
  rateLimit: async () => ({ allowed: true, retryAfter: 0 }),
}))

vi.mock('../apiAuth.js', () => ({
  optionalAuth: async () => null,
}))

vi.mock('../senderBranding.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    resolvePublicDocumentBranding: async () => ({ businessName: 'Summit Roofing', senderName: 'Alex' }),
  }
})

import handler from '../../public-form.js'

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader() { return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

const PDF = Buffer.from('%PDF-1.4\n').toString('base64')

function invite(token) {
  return {
    id: `inv_${token}`,
    token,
    templateId: 'tmpl_1',
    ownerId: 'owner-1',
    ownerEmail: 'owner@example.com',
    recipientEmail: 'client@example.com',
    status: 'pending',
  }
}

describe('client audit helpers', () => {
  it('rejects an expired quote on the calendar day after validUntil', () => {
    expect(quoteValidUntilExpired('2000-01-01', 'America/Chicago', new Date('2026-12-12T18:00:00Z'))).toBe(true)
    expect(quoteValidUntilExpired('2099-01-01', 'America/Chicago', new Date('2026-12-12T18:00:00Z'))).toBe(false)
  })

  it('ignores a client-supplied acceptance timestamp', () => {
    const consent = serverAcceptanceConsent({ acceptedAt: '1999-01-01T00:00:00Z', version: 'anything-I-want' })
    expect(consent.version).not.toBe('anything-I-want')
    expect(consent.acceptedAt.startsWith('1999')).toBe(false)
    expect(serverAcceptanceConsent(null)).toBeNull()
    expect(normalizeSignerName('Jane Client')).toBe('Jane Client')
    expect(normalizeSignerName('QA Client R6')).toBe('QA Client R6')
    expect(normalizeSignerName('Jane')).toBe('Jane')
    expect(normalizeSignerName('12')).toBeNull()
    expect(normalizeSignerName('A')).toBeNull()
  })

  it('reopens an accepted quote when commercial fields change and keeps the snapshot', () => {
    const existing = {
      status: 'accepted',
      revision: 1,
      acceptedSnapshot: { total: 100, hash: 'abc' },
      acceptance: { signerName: 'Jane Client' },
      lineItems: [{ name: 'Old', amount: 100 }],
    }
    const next = { ...existing, lineItems: [{ name: 'New', amount: 50 }], status: 'accepted' }
    const edited = applyOwnerCommercialEdit(existing, next, { lineItems: next.lineItems })
    expect(edited.quote.status).toBe('sent')
    expect(edited.quote.revision).toBe(2)
    expect(edited.quote.acceptedSnapshot.hash).toBe('abc')
    expect(edited.quote.revisionNotice).toBe('Updated quote')
  })

  it('applies a discount before tax and only adds Texas notices for TX', () => {
    expect(quoteDiscountAmount(1000, { discountPercent: 10, discountAmount: 50 })).toBe(150)
    const tx = texasNoticesForQuote({
      profile: { state: 'TX', texasNotices: true, legalName: 'Summit', street: '1 Main', city: 'Austin', postalCode: '78701' },
      insuranceJob: true,
      total: 1500,
      saleDate: '2026-12-12',
    })
    expect(tx.map((notice) => notice.id)).toContain('cancellation')
    expect(tx.map((notice) => notice.id)).toContain('deductible')
    const form = tx.find((notice) => notice.id === 'cancellation-form')
    expect(form.body).toContain('1 Main, Austin, TX 78701')
    expect(form.body).toContain('the third business day after the date of this transaction')
    expect(form.body).not.toContain('[date]')
    const accepted = texasNoticesForQuote({
      profile: { state: 'TX', legalName: 'QA Roofing LLC', street: '100 Congress', city: 'Austin', postalCode: '78701' },
      saleDate: '2026-12-11',
      acceptedAt: '2026-12-11T18:00:00Z',
      accepted: true,
    })
    expect(accepted.find((notice) => notice.id === 'cancellation-form').body).toContain('NOT LATER THAN MIDNIGHT OF 2026-12-16')
    expect(texasNoticesForQuote({ profile: { state: 'CA' }, insuranceJob: true, total: 1500 })).toEqual([])
  })

  it('prints the business name and marks an unselected add-on as optional', () => {
    const html = buildQuoteDocumentHtml({
      quote: {
        title: 'Roof',
        status: 'sent',
        taxRate: 0,
        lineItems: [
          { id: 'a', name: 'Tear-off', amount: 100, quantity: 1 },
          { id: 'b', name: 'Gutter guard', amount: 40, quantity: 1, isOptional: true },
        ],
      },
      invite: { recipientEmail: 'client@example.com' },
      branding: { businessName: 'Summit Roofing', senderName: 'Alex' },
    })
    expect(html).toContain('Summit Roofing')
    expect(html).toContain('Optional – not included')
    expect(html).not.toContain('$40.00')
  })

  it('prints address, phone, and license, and warns when the profile is incomplete', () => {
    const html = buildQuoteDocumentHtml({
      quote: {
        title: 'Roof',
        status: 'sent',
        taxRate: 0,
        discountAmount: 25,
        lineItems: [{ id: 'a', name: 'Tear-off', amount: 250, quantity: 1, unitPrice: 250, priceOverridden: true }],
      },
      branding: {
        businessName: 'QA Roofing LLC',
        business: {
          legalName: 'QA Roofing LLC',
          address: '100 Congress, Austin, TX 78701',
          phone: '512-555-0100',
          licenseNumber: 'ROC-9',
        },
      },
    })
    expect(html).toContain('100 Congress, Austin, TX 78701')
    expect(html).toContain('512-555-0100')
    expect(html).toContain('License ROC-9')
    expect(html).toContain('225.00')
    expect(missingQuoteProfileFields({ state: 'TX', legalName: 'QA Roofing LLC' })).toEqual([
      'street', 'city', 'ZIP code', 'phone', 'license number',
    ])
    expect(missingQuoteProfileFields({
      legalName: 'QA Roofing LLC',
      street: '100 Congress',
      city: 'Austin',
      state: 'TX',
      postalCode: '78701',
      phone: '512-555-0100',
      licenseNumber: 'ROC-9',
    })).toEqual([])
  })

  it('fills the cancellation notice from the public business card, including an address-only card', () => {
    const card = publicBusinessCard({
      legalName: 'QA Roofing LLC',
      street: '100 Congress',
      city: 'Austin',
      state: 'TX',
      postalCode: '78701',
      phone: '512-555-0100',
      licenseNumber: 'ROC-9',
    })
    expect(card.address).toBe('100 Congress, Austin, TX 78701')
    expect(card.street).toBe('100 Congress')
    const fromCard = texasNoticesForQuote({ profile: card, saleDate: '2026-12-12' })
      .find((notice) => notice.id === 'cancellation-form').body
    expect(fromCard).toContain('at 100 Congress, Austin, TX 78701,')
    expect(fromCard).not.toContain('at TX,')

    const addressOnly = {
      legalName: card.legalName,
      businessName: card.businessName,
      state: card.state,
      address: card.address,
      phone: card.phone,
      licenseNumber: card.licenseNumber,
      texasNotices: card.texasNotices,
    }
    expect(addressOnly.street).toBeUndefined()
    const fromAddress = texasNoticesForQuote({ profile: addressOnly, saleDate: '2026-12-12' })
      .find((notice) => notice.id === 'cancellation-form').body
    expect(fromAddress).toContain('at 100 Congress, Austin, TX 78701,')
    expect(fromAddress).not.toContain('at TX,')

    const report = buildReportDocumentHtml({
      report: { title: 'Inspection', sections: [] },
      lead: { name: 'Pat', address: '1 Oak' },
      branding: { businessName: 'Team Name', senderName: 'Alex', business: card },
    })
    expect(report).toContain('QA Roofing LLC')
    expect(report).toContain('100 Congress, Austin, TX 78701')
    expect(report).toContain('512-555-0100')
    expect(report).toContain('License ROC-9')
  })
})

describe('public form submit when email fails', () => {
  beforeEach(() => {
    state.invites = []
    state.submissions = []
    state.failSave = false
    state.send.mockClear()
    process.env.RESEND_API_KEY = 'test-key'
    delete process.env.R2_BUCKET_NAME
  })

  it('stores the submission and returns success when Resend fails', async () => {
    const token = 'token-email-fails-01'
    state.invites.push(invite(token))
    const res = mockRes()
    await handler({
      method: 'POST',
      headers: {},
      body: {
        token,
        pdfBase64: PDF,
        values: { name: 'Jane' },
        consent: { accepted: true },
      },
    }, res)
    expect(res.statusCode).toBe(200)
    expect(res.body.emailDelivered).toBe(false)
    expect(state.submissions).toHaveLength(1)
    expect(state.invites[0].status).toBe('submitted')
    expect(state.send).toHaveBeenCalled()
  })

  it('rejects a submit with no consent and leaves the link usable', async () => {
    const token = 'token-no-consent-01'
    state.invites.push(invite(token))
    const res = mockRes()
    await handler({
      method: 'POST',
      headers: {},
      body: { token, pdfBase64: PDF, values: {} },
    }, res)
    expect(res.statusCode).toBe(400)
    expect(state.submissions).toHaveLength(0)
    expect(state.invites[0].status).toBe('pending')
  })

  it('does not burn the token when the submission cannot be saved', async () => {
    const token = 'token-save-fails-01'
    state.invites.push(invite(token))
    state.failSave = true
    const res = mockRes()
    await handler({
      method: 'POST',
      headers: {},
      body: {
        token,
        pdfBase64: PDF,
        values: {},
        consent: { accepted: true },
      },
    }, res)
    expect(res.statusCode).toBe(500)
    expect(state.invites[0].status).toBe('pending')
  })
})
