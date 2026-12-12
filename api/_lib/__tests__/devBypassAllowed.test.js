import { afterEach, describe, expect, it } from 'vitest'
import { isDevBypassAllowed } from '../devBypassUsers.js'

const ENV_KEYS = ['NODE_ENV', 'VERCEL_ENV', 'DEV_BYPASS', 'ENABLE_DEV_BYPASS']

function snapshotEnv() {
  return Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]))
}

function restoreEnv(saved) {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
}

const spoofedLocalhost = {
  headers: {
    origin: 'http://localhost',
    host: 'localhost:3000',
    'x-forwarded-host': '127.0.0.1:3000',
  },
}

describe('dev bypass is gated on server env, not request headers', () => {
  const saved = snapshotEnv()

  afterEach(() => {
    restoreEnv(saved)
  })

  it('rejects a localhost Origin on a Vercel preview even when the flag is set', () => {
    process.env.NODE_ENV = 'production'
    process.env.VERCEL_ENV = 'preview'
    process.env.DEV_BYPASS = '1'
    delete process.env.ENABLE_DEV_BYPASS
    expect(isDevBypassAllowed(spoofedLocalhost)).toBe(false)
  })

  it('rejects localhost headers when the explicit flag is missing', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.VERCEL_ENV
    delete process.env.DEV_BYPASS
    delete process.env.ENABLE_DEV_BYPASS
    expect(isDevBypassAllowed(spoofedLocalhost)).toBe(false)
  })

  it('allows the bypass only for a local process with DEV_BYPASS=1', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.VERCEL_ENV
    process.env.DEV_BYPASS = '1'
    delete process.env.ENABLE_DEV_BYPASS
    expect(isDevBypassAllowed({ headers: { origin: 'https://evil.example' } })).toBe(true)
  })

  it('accepts ENABLE_DEV_BYPASS=true when VERCEL_ENV is unset and NODE_ENV is not production', () => {
    process.env.NODE_ENV = 'test'
    delete process.env.VERCEL_ENV
    delete process.env.DEV_BYPASS
    process.env.ENABLE_DEV_BYPASS = 'true'
    expect(isDevBypassAllowed(spoofedLocalhost)).toBe(true)
  })

  it('refuses production and preview even if NODE_ENV is development and the flag is on', () => {
    process.env.NODE_ENV = 'development'
    process.env.DEV_BYPASS = '1'
    delete process.env.ENABLE_DEV_BYPASS
    process.env.VERCEL_ENV = 'production'
    expect(isDevBypassAllowed(spoofedLocalhost)).toBe(false)
    process.env.VERCEL_ENV = 'preview'
    expect(isDevBypassAllowed(spoofedLocalhost)).toBe(false)
  })
})
