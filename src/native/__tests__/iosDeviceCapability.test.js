import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('iOS device capability', () => {
  it('requires arm64 instead of armv7', () => {
    const plist = readFileSync('ios/App/App/Info.plist', 'utf8')
    expect(plist).toContain('<key>UIRequiredDeviceCapabilities</key>')
    expect(plist).toMatch(/<key>UIRequiredDeviceCapabilities<\/key>\s*<array>\s*<string>arm64<\/string>/)
    expect(plist).not.toContain('<string>armv7</string>')
  })
})
