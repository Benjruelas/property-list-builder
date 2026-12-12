import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

function source(relativePath) {
  return readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8')
}

describe('auth and lead field ids', () => {
  it('gives sign-in, sign-up, and password reset their own email ids', () => {
    const login = source('Login.jsx')
    const signup = source('SignUp.jsx')
    const forgot = source('ForgotPassword.jsx')
    expect(login).toContain('id="login-email"')
    expect(login).toContain('htmlFor="login-email"')
    expect(login).toContain('id="login-password"')
    expect(signup).toContain('id="signup-email"')
    expect(signup).toContain('htmlFor="signup-email"')
    expect(signup).toContain('id="signup-password"')
    expect(forgot).toContain('id="forgot-email"')
    expect(login + signup + forgot).not.toContain('id="email"')
  })

  it('shows the reset confirmation in the body only', () => {
    const forgot = source('ForgotPassword.jsx')
    const view = forgot.slice(forgot.indexOf('return ('))
    expect(view.match(/\{sentMessage\}/g)).toHaveLength(1)
    expect(view).toContain("Password reset request finished.")
    expect(view).not.toContain('emailSent\n              ? sentMessage')
  })

  it('labels the create-lead name fields', () => {
    const dialog = source('CreateLeadDialog.jsx')
    expect(dialog).toContain('htmlFor="lead-first-name"')
    expect(dialog).toContain('id="lead-first-name"')
    expect(dialog).toContain('placeholder="First name"')
    expect(dialog).toContain('aria-label="First name"')
    expect(dialog).toContain('htmlFor="lead-last-name"')
    expect(dialog).toContain('id="lead-last-name"')
    expect(dialog).toContain('placeholder="Last name"')
    expect(dialog).toContain('aria-label="Last name"')
  })
})
