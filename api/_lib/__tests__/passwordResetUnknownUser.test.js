import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isUnknownPasswordResetAccount, PASSWORD_RESET_AMBIGUOUS_MESSAGE } from '../passwordResetDelivery.js'

const state = vi.hoisted(() => ({
  createPasswordResetLink: vi.fn(),
  send: vi.fn(async () => ({ data: { id: 'em_test' } })),
}))

vi.mock('resend', () => ({
  Resend: class {
    constructor() {
      this.emails = { send: (...args) => state.send(...args) }
    }
  },
}))

vi.mock('../firebaseAdmin.js', () => ({
  createPasswordResetLink: (...args) => state.createPasswordResetLink(...args),
}))

vi.mock('../rateLimit.js', () => ({
  rateLimit: async () => ({ allowed: true, retryAfter: 0 }),
}))

import handler from '../../auth-password-reset-request.js'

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

describe('unknown password reset accounts', () => {
  beforeEach(() => {
    state.createPasswordResetLink.mockReset()
    state.send.mockClear()
    process.env.RESEND_API_KEY = 'test-key'
  })

  it('treats the Firebase action-link assertion as an unknown account', () => {
    const err = new Error('INTERNAL ASSERT FAILED: Unable to create the email action link')
    err.code = 'auth/internal-error'
    expect(isUnknownPasswordResetAccount(err)).toBe(true)
    expect(isUnknownPasswordResetAccount({ code: 'auth/user-not-found' })).toBe(true)
    expect(isUnknownPasswordResetAccount(new Error('network down'))).toBe(false)
  })

  it('returns the ambiguous 200 and does not send mail', async () => {
    state.createPasswordResetLink.mockRejectedValue(
      Object.assign(new Error('INTERNAL ASSERT FAILED: Unable to create the email action link'), {
        code: 'auth/internal-error',
      }),
    )
    const res = mockRes()
    await handler({
      method: 'POST',
      headers: {},
      socket: {},
      body: { email: 'nobody@example.com' },
    }, res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ success: true, message: PASSWORD_RESET_AMBIGUOUS_MESSAGE })
    expect(state.send).not.toHaveBeenCalled()
  })
})
