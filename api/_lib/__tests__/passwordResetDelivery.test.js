import { describe, expect, it } from 'vitest'
import {
  PASSWORD_RESET_AMBIGUOUS_MESSAGE,
  passwordResetDeliveryError,
} from '../passwordResetDelivery.js'

describe('password reset delivery', () => {
  it('rejects a provider response that has no message id', () => {
    expect(passwordResetDeliveryError({ data: {} })).toBe('Email provider did not accept the message.')
    expect(passwordResetDeliveryError({ error: { message: 'rate limited' } })).toBe('rate limited')
    expect(passwordResetDeliveryError({ data: { id: 'em_1' } })).toBeNull()
  })

  it('does not claim the mailbox received the message', () => {
    expect(PASSWORD_RESET_AMBIGUOUS_MESSAGE).not.toMatch(/email sent/i)
    expect(PASSWORD_RESET_AMBIGUOUS_MESSAGE).toMatch(/if an account exists/i)
  })
})
