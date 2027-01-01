import { beforeEach, describe, expect, it, vi } from 'vitest'

const { store } = vi.hoisted(() => ({
  store: new Map(),
}))

function clone(value) {
  if (value == null || typeof value !== 'object') return value
  return JSON.parse(JSON.stringify(value))
}

vi.mock('../kvBootstrap.js', () => ({
  kvAvailable: true,
  kv: {
    set: async (key, value, opts = {}) => {
      if ((opts.nx || opts.NX) && store.has(key)) return null
      store.set(key, clone(value))
      return 'OK'
    },
    get: async (key) => {
      await new Promise((resolve) => setTimeout(resolve, 8))
      return store.has(key) ? clone(store.get(key)) : null
    },
    del: async (key) => (store.delete(key) ? 1 : 0),
    eval: async (_script, keys) => {
      const key = Array.isArray(keys) ? keys[0] : null
      if (key) store.delete(key)
      return 1
    },
  },
}))

vi.mock('../rateLimit.js', () => ({
  enforceIpRateLimit: async () => false,
}))

vi.mock('../quoteInvites.js', () => ({
  findQuoteInviteByToken: async (token) => ({
    invite: {
      token: String(token || ''),
      quoteId: 'q-race',
      status: 'pending',
      recipientEmail: 'client@example.com',
      message: '',
    },
    index: 0,
    error: null,
  }),
  getAllQuoteInvites: async () => [],
  saveAllQuoteInvites: async () => {},
  escapeHtml: (value) => String(value || ''),
}))

vi.mock('../senderBranding.js', () => ({
  resolvePublicDocumentBranding: async () => null,
  resolveSenderBranding: async () => null,
}))

vi.mock('../activityLog.js', () => ({
  logTeamActivity: async () => {},
}))

vi.mock('../teams.js', () => ({
  getAllTeams: async () => [],
  loadTeamsForUser: () => [],
}))

vi.mock('../syncQuoteToDeal.js', () => ({
  syncQuoteToDealOnAccept: async () => {},
  syncQuotePaymentOnPaid: async () => {},
}))

vi.mock('../pushUtils.js', () => ({
  notifyQuoteResponded: async () => {},
  notifyQuoteViewed: async () => {},
}))

import handler from '../../public-quote.js'
import { commitQuoteCheckoutSession, getQuoteById } from '../quoteStore.js'

const TOKEN = 'race-token-1'
const CONSENT = { acceptedAt: '2026-12-12T00:00:00.000Z', version: 'v1' }

function sentQuote(overrides = {}) {
  return {
    id: 'q-race',
    ownerId: 'owner-1',
    ownerEmail: 'owner@example.com',
    status: 'sent',
    title: 'Roof',
    clientName: 'Client',
    lineItems: [{ id: 'li', name: 'Work', quantity: 1, unitPrice: 100, amount: 100 }],
    taxRate: 0,
    total: 100,
    paymentEnabled: false,
    ...overrides,
  }
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

function post(body) {
  const res = mockRes()
  return handler({
    method: 'POST',
    query: {},
    headers: { 'user-agent': 'vitest' },
    body: { token: TOKEN, ...body },
  }, res).then(() => res)
}

function accept(message) {
  return post({
    action: 'accept',
    message,
    consent: CONSENT,
  })
}

describe('public quote response races', () => {
  beforeEach(() => {
    store.clear()
    store.set('user_quotes', [sentQuote()])
  })

  it('lets exactly one of two concurrent accepts return 200', async () => {
    const results = await Promise.all([
      accept('Ada Lovelace'),
      accept('Grace Hopper'),
    ])
    const codes = results.map((res) => res.statusCode).sort((a, b) => a - b)
    expect(codes).toEqual([200, 410])

    const winner = results.find((res) => res.statusCode === 200)
    const loser = results.find((res) => res.statusCode === 410)
    expect(loser.body.error).toBe('This quote has already been responded to')
    expect(loser.body.status).toBe('accepted')
    expect(winner.body.ok).toBe(true)
    expect(winner.body.status).toBe('accepted')

    const stored = await getQuoteById('q-race')
    expect(stored.quote.status).toBe('accepted')
    expect(stored.quote.clientResponse.message).toBe(winner.body.quote.clientResponse.message)
    expect(['Ada Lovelace', 'Grace Hopper']).toContain(stored.quote.clientResponse.message)
  }, 15000)

  it('returns 410 to a second accept after the first has landed', async () => {
    const first = await accept('Ada Lovelace')
    const second = await accept('Grace Hopper')
    expect(first.statusCode).toBe(200)
    expect(second.statusCode).toBe(410)
    expect(second.body.error).toBe('This quote has already been responded to')
    const stored = await getQuoteById('q-race')
    expect(stored.quote.clientResponse.message).toBe('Ada Lovelace')
  }, 15000)

  it('lets exactly one of two concurrent declines return 200', async () => {
    const results = await Promise.all([
      post({ action: 'decline', message: 'Too high' }),
      post({ action: 'decline', message: 'Going elsewhere' }),
    ])
    const codes = results.map((res) => res.statusCode).sort((a, b) => a - b)
    expect(codes).toEqual([200, 410])
    const stored = await getQuoteById('q-race')
    expect(stored.quote.status).toBe('declined')
    expect(stored.quote.clientResponse.action).toBe('decline')
  }, 15000)

  it('does not let checkout replace a quote that was paid under the lock', async () => {
    store.set('user_quotes', [sentQuote({
      status: 'paid',
      paidAt: '2026-12-12T00:00:00.000Z',
      stripeSessionId: 'cs_paid',
    })])
    const result = await commitQuoteCheckoutSession({
      ...sentQuote({ status: 'accepted' }),
      stripeSessionId: 'cs_late',
      updatedAt: '2026-12-12T00:00:01.000Z',
    })
    expect(result.ok).toBe(false)
    expect(result.status).toBe(400)
    expect(result.error).toBe('Quote is already paid')
    const stored = await getQuoteById('q-race')
    expect(stored.quote.status).toBe('paid')
    expect(stored.quote.stripeSessionId).toBe('cs_paid')
  })

  it('does not let checkout attach a session after a decline won the lock', async () => {
    store.set('user_quotes', [sentQuote({
      status: 'declined',
      clientResponse: { action: 'decline', message: '', respondedAt: '2026-12-12T00:00:00.000Z' },
    })])
    const result = await commitQuoteCheckoutSession({
      ...sentQuote({ status: 'accepted' }),
      stripeSessionId: 'cs_late',
      updatedAt: '2026-12-12T00:00:01.000Z',
    })
    expect(result.ok).toBe(false)
    expect(result.status).toBe(410)
    expect(result.error).toBe('This quote has already been responded to')
    const stored = await getQuoteById('q-race')
    expect(stored.quote.status).toBe('declined')
    expect(stored.quote.stripeSessionId).toBeUndefined()
  })
})
