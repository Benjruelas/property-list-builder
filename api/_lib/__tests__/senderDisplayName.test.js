import { describe, expect, it } from 'vitest'
import { senderDisplayName } from '../senderBranding.js'

describe('sender display name', () => {
  it('uses the account name before the email prefix', () => {
    expect(senderDisplayName({
      displayName: 'QA Solo',
      email: 'zm7g6jts+ks-solo@mail.grokbot.com',
    })).toBe('QA Solo')
  })

  it('prefers the saved profile name, then falls back to the email prefix', () => {
    expect(senderDisplayName({
      profileName: 'North Texas Roofing',
      displayName: 'QA Solo',
      email: 'zm7g6jts+ks-solo@mail.grokbot.com',
    })).toBe('North Texas Roofing')
    expect(senderDisplayName({
      email: 'zm7g6jts+ks-solo@mail.grokbot.com',
    })).toBe('zm7g6jts+ks-solo')
  })
})
