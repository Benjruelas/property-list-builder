import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('password reset confirmation', () => {
  it('shows the reset confirmation in the body only', () => {
    const forgot = readFileSync('src/components/ForgotPassword.jsx', 'utf8')
    const view = forgot.slice(forgot.indexOf('return ('))
    expect(view.match(/\{sentMessage\}/g)).toHaveLength(1)
    expect(view).toContain('Password reset request finished.')
    expect(view).not.toContain('emailSent\n              ? sentMessage')
  })
})
