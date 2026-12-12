import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map()
const constructEvent = vi.fn()
const markQuotePaidFromStripe = vi.fn()

vi.mock('../kvBootstrap.js', () => ({
  kvAvailable: true,
  kv: {
    set: async (key, value, opts = {}) => {
      if (opts.nx && store.has(key)) return null
      store.set(key, value)
      return 'OK'
    },
    get: async (key) => (store.has(key) ? store.get(key) : null),
    del: async (key) => {
      const had = store.delete(key)
      return had ? 1 : 0
    },
  },
}))

vi.mock('stripe', () => ({
  default: class Stripe {
    constructor() {
      this.webhooks = {
        constructEvent: (...args) => constructEvent(...args),
      }
    }
  },
}))

vi.mock('../../public-quote.js', () => ({
  markQuotePaidFromStripe: (...args) => markQuotePaidFromStripe(...args),
}))

import handler from '../../stripe-webhook.js'

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
  }
}

function paidEvent(id = 'evt_paid_1') {
  return {
    id,
    type: 'checkout.session.completed',
    data: {
      object: {
        payment_status: 'paid',
        payment_intent: 'pi_123',
        metadata: { quoteId: 'quote_1' },
      },
    },
  }
}

function request() {
  return {
    method: 'POST',
    headers: { 'stripe-signature': 'sig_test' },
    body: '{}',
  }
}

describe('stripe webhook retry after a failed delivery', () => {
  beforeEach(() => {
    store.clear()
    constructEvent.mockReset().mockReturnValue(paidEvent())
    markQuotePaidFromStripe.mockReset().mockResolvedValue({ ok: true })
    process.env.STRIPE_SECRET_KEY = 'sk_test'
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'
  })

  it('does not keep the event id after handling throws, and a retry marks the quote paid', async () => {
    markQuotePaidFromStripe
      .mockRejectedValueOnce(new Error('quote store unavailable'))
      .mockResolvedValue({ ok: true, quote: { id: 'quote_1', status: 'paid' } })

    const failed = mockRes()
    await handler(request(), failed)
    expect(failed.statusCode).toBe(500)
    expect(store.has('idempotency:stripe:evt_paid_1')).toBe(false)
    expect(markQuotePaidFromStripe).toHaveBeenCalledTimes(1)

    const retried = mockRes()
    await handler(request(), retried)
    expect(retried.statusCode).toBe(200)
    expect(retried.body).toEqual({ received: true })
    expect(markQuotePaidFromStripe).toHaveBeenCalledTimes(2)
    expect(store.get('idempotency:stripe:evt_paid_1')).toBe('done')

    const duplicate = mockRes()
    await handler(request(), duplicate)
    expect(duplicate.statusCode).toBe(200)
    expect(duplicate.body).toEqual({ received: true, duplicate: true })
    expect(markQuotePaidFromStripe).toHaveBeenCalledTimes(2)
  })

  it('returns non-2xx while another delivery still holds the pending reservation', async () => {
    store.set('idempotency:stripe:evt_paid_1', 'pending')
    const res = mockRes()
    await handler(request(), res)
    expect(res.statusCode).toBeGreaterThanOrEqual(400)
    expect(markQuotePaidFromStripe).not.toHaveBeenCalled()
    expect(store.get('idempotency:stripe:evt_paid_1')).toBe('pending')
  })
})
