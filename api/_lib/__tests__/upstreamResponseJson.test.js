import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const authenticate = vi.fn()

vi.mock('../auth.js', () => ({
  authenticate: (...args) => authenticate(...args),
}))

vi.mock('../rateLimit.js', () => ({
  enforceIpRateLimit: vi.fn(async () => false),
}))

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    send() {
      const err = new Error('missing')
      err.name = 'NoSuchKey'
      err.$metadata = { httpStatusCode: 404 }
      return Promise.reject(err)
    }
  },
  GetObjectCommand: class {},
  PutObjectCommand: class {},
}))

import sentinelHandler from '../../sentinel-imagery.js'
import { exchangeGoogleAuthCode } from '../googleHandoff.js'

const ENV_KEYS = [
  'GOOGLE_OAUTH_WEB_CLIENT_ID',
  'VITE_GOOGLE_OAUTH_WEB_CLIENT_ID',
  'GOOGLE_OAUTH_WEB_CLIENT_SECRET',
  'GOOGLE_CLIENT_SECRET',
  'FIREBASE_API_KEY',
  'VITE_FIREBASE_API_KEY',
]
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]))

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    removeHeader(key) { delete this.headers[key]; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end(payload) { this.ended = payload; return this },
  }
}

function walkJs(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walkJs(path, out)
    else if (path.endsWith('.js')) out.push(path)
  }
  return out
}

describe('upstream fetch bodies stay response.json()', () => {
  beforeEach(() => {
    authenticate.mockReset()
    authenticate.mockResolvedValue({ user: { uid: 'user-1' } })
    vi.unstubAllGlobals()
    for (const key of ENV_KEYS) delete process.env[key]
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key]
      else process.env[key] = savedEnv[key]
    }
  })

  it('reads Wayback selection JSON before fetching a version tile', async () => {
    const urls = []
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      urls.push(String(url))
      if (String(url).includes('MapServer?f=json')) {
        return jsonResponse({
          Selection: [{ Name: 'Wayback 2020-01-15', M: 99 }],
        })
      }
      return new Response('', { status: 404 })
    }))

    const res = mockRes()
    await sentinelHandler({
      method: 'GET',
      headers: {},
      query: { lat: '32.78', lng: '-96.80', from_year: '2020', to_year: '2020' },
    }, res)

    expect(res.statusCode).toBe(200)
    expect(urls.some((url) => url.includes('/tile/99/'))).toBe(true)
  })

  it('reads the Google web client id from the identity toolkit body', async () => {
    process.env.FIREBASE_API_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ clientId: 'web-client-from-json' })))
    vi.resetModules()
    const { resolveGoogleOAuthWebClientId } = await import('../googleHandoff.js')
    await expect(resolveGoogleOAuthWebClientId()).resolves.toBe('web-client-from-json')
  })

  it('reads a failed Google token exchange body', async () => {
    process.env.GOOGLE_OAUTH_WEB_CLIENT_ID = 'client-id'
    process.env.GOOGLE_OAUTH_WEB_CLIENT_SECRET = 'secret'
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({
      error: 'invalid_grant',
      error_description: 'code expired',
    }, 400)))
    await expect(exchangeGoogleAuthCode({
      code: 'c',
      redirectUri: 'https://knockscout.app/cb',
      codeVerifier: 'v',
    })).rejects.toThrow('code expired')
  })

  it('does not call sendJson on an upstream response', () => {
    const apiRoot = fileURLToPath(new URL('../../', import.meta.url))
    const hits = []
    for (const file of walkJs(apiRoot)) {
      const text = readFileSync(file, 'utf8')
      if (/sendJson\([^)]*statusCode/.test(text) || /sendJson\([^)]*,\s*\)/.test(text)) {
        hits.push(file)
      }
    }
    expect(hits).toEqual([])
  })
})
