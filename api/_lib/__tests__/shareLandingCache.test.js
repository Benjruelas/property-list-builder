import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const resolveSharePreview = vi.fn()

vi.mock('../resourceShareResolve.js', () => ({
  resolveSharePreview: (...args) => resolveSharePreview(...args),
}))

vi.mock('../rateLimit.js', () => ({
  rateLimit: async () => ({ allowed: true, retryAfter: 0 }),
}))

import handler from '../../share-landing.js'

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    send(payload) { this.body = payload; return this },
    end() { return this },
  }
}

function req(token = 'tok_live_share_01') {
  return {
    method: 'GET',
    headers: { host: 'app.test', 'x-forwarded-proto': 'https' },
    query: { token },
  }
}

describe('share landing cache', () => {
  beforeEach(() => {
    resolveSharePreview.mockReset()
  })

  it('keeps the public preview for an active link and does not CDN-cache it', async () => {
    resolveSharePreview.mockResolvedValue({
      error: null,
      preview: { resourceType: 'lead', name: 'Ada Lovelace', address: '100 First St' },
      description: '100 First St',
    })
    const res = mockRes()
    await handler(req(), res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('Ada Lovelace')
    expect(res.body).toContain('og:title')
    expect(res.headers['Cache-Control']).toMatch(/no-store/)
    expect(res.headers['Cache-Control']).toMatch(/private/)
    expect(res.headers['Cache-Control']).not.toMatch(/s-maxage/)
    expect(res.headers['CDN-Cache-Control']).toBe('no-store')
    expect(res.headers['Vercel-CDN-Cache-Control']).toBe('no-store')
  })

  it('returns 404 after revoke without a CDN-cacheable body', async () => {
    resolveSharePreview.mockResolvedValue({
      error: 'revoked',
      preview: null,
      description: null,
    })
    const res = mockRes()
    await handler(req(), res)
    expect(res.statusCode).toBe(404)
    expect(res.body).toContain('no longer available')
    expect(res.body).not.toContain('Ada Lovelace')
    expect(res.headers['Cache-Control']).toMatch(/no-store/)
    expect(res.headers['CDN-Cache-Control']).toBe('no-store')
  })

  it('declares no-store headers for /s/ in vercel.json', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
    const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'))
    const shareHeaders = config.headers.find((entry) => entry.source === '/s/:token')
    expect(shareHeaders).toBeTruthy()
    const cache = shareHeaders.headers.find((header) => header.key === 'Cache-Control')
    expect(cache.value).toMatch(/no-store/)
    expect(cache.value).not.toMatch(/s-maxage/)
  })
})
