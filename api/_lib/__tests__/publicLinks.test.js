import { describe, it, expect } from 'vitest'
import {
  generatePublicInviteToken,
  buildQuotePublicUrl,
  buildReportPublicUrl,
  buildQuotePublicPath,
  resolvePublicAppOrigin,
  DEFAULT_PUBLIC_WEB_ORIGIN,
} from '../publicLinks.js'

describe('publicLinks', () => {
  it('generates high-entropy invite tokens (>=128 bits)', () => {
    const token = generatePublicInviteToken()
    expect(token).toHaveLength(22)
    expect(token).toMatch(/^[0-9A-Za-z]+$/)
  })

  it('builds short public URLs', () => {
    expect(buildQuotePublicUrl('https://app.test', 'Ab3xK9mP2r')).toBe('https://app.test/q/Ab3xK9mP2r')
    expect(buildReportPublicUrl('https://app.test', 'H3nQw8zK2p')).toBe('https://app.test/r/H3nQw8zK2p')
  })

  it('builds quote paths with payment query params', () => {
    expect(buildQuotePublicPath('Ab3xK9mP2r', { payment: 'success' })).toBe('/q/Ab3xK9mP2r?payment=success')
  })

  it('resolvePublicAppOrigin ignores Capacitor and localhost', () => {
    expect(resolvePublicAppOrigin({
      headers: { origin: 'capacitor://localhost', host: 'localhost' },
    })).toBe(DEFAULT_PUBLIC_WEB_ORIGIN)
    expect(resolvePublicAppOrigin({
      headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'knockscout.app' },
    })).toBe('https://knockscout.app')
  })
})
