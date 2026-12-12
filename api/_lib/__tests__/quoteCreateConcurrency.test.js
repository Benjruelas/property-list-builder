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

vi.mock('../apiAuth.js', () => ({
  requireAuth: async (req) => req.user,
}))

vi.mock('../memberFeatureGate.js', () => ({
  denyMemberFeature: async () => false,
}))

vi.mock('../billingStore.js', () => ({
  requirePlanFeature: async () => true,
}))

vi.mock('../senderBranding.js', () => ({
  resolveSenderBranding: async () => ({ senderName: 'Owner' }),
}))

vi.mock('../teams.js', () => ({
  getAllTeams: async () => [],
}))

vi.mock('../access.js', () => ({
  userHasTeamMembership: () => null,
}))

vi.mock('../leadAccess.js', () => ({
  getVisibleLeads: async () => [],
  getLeadWithAccess: async () => null,
}))

import handler from '../../quotes.js'
import { getAllQuotes, getQuoteById, updateQuoteAtIndex } from '../quoteStore.js'

const user = { uid: 'solo-1', email: 'solo@example.com' }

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

function quoteBody(title) {
  return {
    title,
    lineItems: [{ id: 'li', name: 'Work', quantity: 1, unitPrice: 10, amount: 10 }],
  }
}

function call(method, body, query = {}) {
  const res = mockRes()
  return handler({ method, body, query, headers: {}, user }, res).then(() => res)
}

describe('quote creates are atomic', () => {
  beforeEach(() => {
    store.clear()
  })

  it('keeps all 25 quotes created in parallel and each one reads back', async () => {
    const results = await Promise.all(
      Array.from({ length: 25 }, (_, index) => call('POST', quoteBody(`Quote ${index}`))),
    )
    expect(results.map((res) => res.statusCode)).toEqual(Array(25).fill(201))
    const ids = results.map((res) => res.body.quote.id)
    expect(new Set(ids).size).toBe(25)

    const stored = await getAllQuotes()
    expect(stored).toHaveLength(25)
    for (const id of ids) {
      const one = await call('GET', undefined, { quoteId: id })
      expect(one.statusCode).toBe(200)
      expect(one.body.quote.id).toBe(id)
    }
  }, 30000)

  it('keeps an accepted quote accepted while more quotes are created', async () => {
    const first = await call('POST', quoteBody('Roof'))
    expect(first.statusCode).toBe(201)
    const quoteId = first.body.quote.id
    await call('PATCH', { quoteId, status: 'sent' })

    const staleSent = {
      ...(await getQuoteById(quoteId)).quote,
      status: 'sent',
      updatedAt: new Date().toISOString(),
    }
    const creates = Array.from({ length: 25 }, (_, index) => call('POST', quoteBody(`Follow up ${index}`)))
    const [accepted, ...rest] = await Promise.all([
      call('PATCH', { quoteId, status: 'accepted' }),
      updateQuoteAtIndex([], 0, staleSent),
      ...creates,
    ])

    expect(accepted.statusCode).toBe(200)
    const created = rest.slice(1)
    expect(created.every((res) => res.statusCode === 201)).toBe(true)
    const read = await call('GET', undefined, { quoteId })
    expect(read.statusCode).toBe(200)
    expect(read.body.quote.status).toBe('accepted')
    const stored = await getAllQuotes()
    expect(stored).toHaveLength(26)
    expect(stored.find((quote) => quote.id === quoteId)?.status).toBe('accepted')
    expect(stored.map((quote) => quote.id)).toEqual(expect.arrayContaining(
      created.map((res) => res.body.quote.id),
    ))
  }, 30000)
})
