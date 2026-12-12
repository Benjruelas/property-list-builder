import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const plistPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../ios/App/App/Info.plist',
)

describe('iOS UIRequiredDeviceCapabilities', () => {
  it('requires arm64 and does not list armv7', () => {
    const plist = readFileSync(plistPath, 'utf8')
    const capabilities = plist.match(/<key>UIRequiredDeviceCapabilities<\/key>\s*<array>([\s\S]*?)<\/array>/)
    expect(capabilities).not.toBeNull()
    expect(capabilities[1]).toContain('<string>arm64</string>')
    expect(capabilities[1]).not.toContain('armv7')
  })
})
