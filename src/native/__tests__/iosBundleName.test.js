import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('iOS bundle name', () => {
  it('uses KnockScout in the system account prompt', () => {
    const plist = readFileSync('ios/App/App/Info.plist', 'utf8')
    expect(plist).toContain('<key>CFBundleName</key>\n\t<string>KnockScout</string>')
    expect(plist).toContain('<key>CFBundleDisplayName</key>\n\t<string>KnockScout</string>')
  })
})
