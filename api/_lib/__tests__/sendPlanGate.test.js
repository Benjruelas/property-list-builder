import { beforeEach, describe, expect, it, vi } from 'vitest'

const kvStore = vi.hoisted(() => new Map())
const emailSend = vi.hoisted(() => vi.fn(async () => ({ data: { id: 'email_1' }, error: null })))
const saveQuoteInvites = vi.hoisted(() => vi.fn(async () => {}))
const saveReportInvites = vi.hoisted(() => vi.fn(async () => {}))
const getQuoteById = vi.hoisted(() => vi.fn())
const getPhotoReportById = vi.hoisted(() => vi.fn())

vi.mock('resend', () => ({
  Resend: class {
    emails = { send: emailSend }
  },
}))

vi.mock('../kvBootstrap.js', () => ({
  kvAvailable: true,
  kv: {
    get: async (key) => (kvStore.has(key) ? kvStore.get(key) : null),
    set: async (key, value) => {
      kvStore.set(key, value)
      return 'OK'
    },
  },
}))

vi.mock('../apiAuth.js', () => ({
  requireAuth: async (req) => req.user || null,
}))

vi.mock('../memberFeatureGate.js', () => ({
  denyMemberFeature: async () => false,
}))

vi.mock('../rateLimit.js', () => ({
  rateLimit: async () => ({ allowed: true, remaining: 100, retryAfter: 0 }),
}))

vi.mock('../quoteInvites.js', () => ({
  generateToken: () => 'quotetoken1234567890ab',
  isValidEmail: (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '')),
  escapeHtml: (value) => String(value ?? ''),
  getAllQuoteInvites: async () => [],
  saveAllQuoteInvites: saveQuoteInvites,
  supersedePendingQuoteInvites: (invites) => ({ invites }),
  revokeQuoteInvitesForQuote: async () => 0,
  hasPriorQuoteInvite: () => false,
  findActiveQuoteInviteByToken: () => null,
  findActiveLinkOnlyQuoteInvite: () => null,
}))

vi.mock('../reportInvites.js', () => ({
  generateReportToken: () => 'reporttoken1234567890a',
  getAllReportInvites: async () => [],
  saveAllReportInvites: saveReportInvites,
  isValidReportEmail: (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '')),
  supersedePendingReportInvites: (invites) => ({ invites }),
  findActiveReportInviteByToken: () => null,
  findActiveLinkOnlyReportInvite: () => null,
  revokeReportInvitesForReport: async () => 0,
}))

vi.mock('../quoteStore.js', () => ({
  getQuoteById,
  updateQuoteAtIndex: async (_all, _index, quote) => quote,
}))

vi.mock('../reportStore.js', () => ({
  getPhotoReportById,
  updatePhotoReportAtIndex: async (_all, _index, report) => report,
}))

vi.mock('../senderBranding.js', () => ({
  resolveSendAsSender: async ({ actingUser }) => ({
    uid: actingUser.uid,
    email: actingUser.email,
    branding: {
      senderName: 'Ada',
      senderEmail: actingUser.email,
      businessName: 'Ada Co',
      companyEmail: '',
    },
  }),
  buildBrandedEmailHtml: ({ bodyHtml }) => bodyHtml,
  buildFromAddress: (from) => from,
  escapeHtml: (value) => String(value ?? ''),
}))

vi.mock('../activityLog.js', () => ({
  logTeamActivity: async () => {},
  actorLabel: () => 'Ada',
}))

vi.mock('../leadAccess.js', () => ({
  getLeadWithAccess: async () => ({ lead: { id: 'lead-1', address: '1 Main' } }),
  getAllLeads: async () => [],
}))

vi.mock('../ensureReportPdf.js', () => ({
  ensureReportPdf: async () => {},
}))

vi.mock('../publicReportPayload.js', () => ({
  leadDisplayName: () => '1 Main',
}))

import quotesSend from '../../quotes-send.js'
import reportsSend from '../../photo-reports-send.js'

const CREATED_AFTER_CUTOFF = '2026-12-01T00:00:00.000Z'

function user(uid = 'user-1') {
  return { uid, email: 'owner@example.com', createdAt: CREATED_AFTER_CUTOFF }
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    removeHeader(key) { delete this.headers[key]; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

function post(handler, body, actor = user()) {
  const res = mockRes()
  return handler({
    method: 'POST',
    headers: { origin: 'https://knockscout.app' },
    body,
    user: actor,
  }, res).then(() => res)
}

function seedBilling(record, uid = 'user-1') {
  kvStore.set(`user_billing_${uid}`, JSON.stringify({ uid, email: 'owner@example.com', ...record }))
}

function expiredTrial() {
  seedBilling({
    plan: 'starter',
    status: 'none',
    grandfathered: false,
    trialPlan: 'growth',
    trialStartedAt: '2026-12-01T00:00:00.000Z',
    trialEndsAt: new Date(Date.now() - 60_000).toISOString(),
  })
}

function activeTrial() {
  seedBilling({
    plan: 'starter',
    status: 'none',
    grandfathered: false,
    trialPlan: 'growth',
    trialStartedAt: new Date().toISOString(),
    trialEndsAt: new Date(Date.now() + 86_400_000).toISOString(),
  })
}

function grandfathered() {
  seedBilling({
    plan: 'business',
    status: 'active',
    grandfathered: true,
    grandfatheredAt: '2026-10-01T00:00:00.000Z',
  })
}

describe('send plan gate', () => {
  beforeEach(() => {
    kvStore.clear()
    emailSend.mockClear()
    saveQuoteInvites.mockClear()
    saveReportInvites.mockClear()
    getQuoteById.mockReset()
    getPhotoReportById.mockReset()
    getQuoteById.mockImplementation(async (id) => ({
      quote: { id, ownerId: 'user-1', title: 'Roof', total: 10, status: 'draft' },
      index: 0,
      all: [],
    }))
    getPhotoReportById.mockImplementation(async (id) => ({
      report: { id, ownerId: 'user-1', leadId: 'lead-1', title: 'Photos', status: 'draft' },
      index: 0,
      all: [],
    }))
    vi.stubEnv('RESEND_API_KEY', 'test-key')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('refuses an expired trial before a quote link or email is created', async () => {
    expiredTrial()
    const link = await post(quotesSend, { quoteId: 'q1', generateOnly: true })
    expect(link.statusCode).toBe(403)
    expect(link.body).toMatchObject({
      code: 'PLAN_REQUIRED',
      plan: 'starter',
      feature: 'quotes',
      error: 'Quotes require Growth or higher. Manage your plan on knockscout.com.',
    })

    const mailed = await post(quotesSend, { quoteId: 'q1', recipientEmail: 'client@example.com' })
    expect(mailed.statusCode).toBe(403)
    expect(mailed.body.code).toBe('PLAN_REQUIRED')
    expect(getQuoteById).not.toHaveBeenCalled()
    expect(saveQuoteInvites).not.toHaveBeenCalled()
    expect(emailSend).not.toHaveBeenCalled()
  })

  it('refuses an expired trial before a report link or email is created', async () => {
    expiredTrial()
    const link = await post(reportsSend, { reportId: 'r1', generateOnly: true })
    expect(link.statusCode).toBe(403)
    expect(link.body).toMatchObject({
      code: 'PLAN_REQUIRED',
      plan: 'starter',
      feature: 'reports',
      error: 'Photo reports require Growth or higher. Manage your plan on knockscout.com.',
    })

    const mailed = await post(reportsSend, { reportId: 'r1', recipientEmail: 'client@example.com' })
    expect(mailed.statusCode).toBe(403)
    expect(mailed.body.code).toBe('PLAN_REQUIRED')
    expect(getPhotoReportById).not.toHaveBeenCalled()
    expect(saveReportInvites).not.toHaveBeenCalled()
    expect(emailSend).not.toHaveBeenCalled()
  })

  it('still lets an active trial send a quote link and a report email', async () => {
    activeTrial()
    const link = await post(quotesSend, { quoteId: 'q1', generateOnly: true })
    expect(link.statusCode).toBe(200)
    expect(link.body.quoteLink).toContain('/q/quotetoken1234567890ab')
    expect(emailSend).not.toHaveBeenCalled()

    const mailed = await post(reportsSend, { reportId: 'r1', recipientEmail: 'client@example.com' })
    expect(mailed.statusCode).toBe(200)
    expect(mailed.body.publicUrl).toContain('/r/reporttoken1234567890a')
    expect(emailSend).toHaveBeenCalledTimes(1)
  })

  it('still lets a grandfathered account email a quote and mint a report link', async () => {
    grandfathered()
    const mailed = await post(quotesSend, { quoteId: 'q1', recipientEmail: 'client@example.com' })
    expect(mailed.statusCode).toBe(200)
    expect(mailed.body.code).toBeUndefined()
    expect(mailed.body.quoteLink).toContain('/q/quotetoken1234567890ab')
    expect(emailSend).toHaveBeenCalledTimes(1)

    emailSend.mockClear()
    const link = await post(reportsSend, { reportId: 'r1', generateOnly: true })
    expect(link.statusCode).toBe(200)
    expect(link.body.publicUrl).toContain('/r/reporttoken1234567890a')
    expect(emailSend).not.toHaveBeenCalled()
  })
})
