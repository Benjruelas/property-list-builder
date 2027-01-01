import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../auth.js', () => ({
  authenticate: async () => ({
    user: { uid: 'user-1', email: 'owner@example.com' },
    allowDevBypass: false,
    idToken: 'token',
  }),
}))

import leadsHandler from '../../leads.js'
import pipelinesHandler from '../../pipelines.js'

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

function malformedJsonRequest(method = 'POST') {
  const req = {
    method,
    headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
    query: {},
  }
  Object.defineProperty(req, 'body', {
    enumerable: true,
    get() {
      const err = new Error('Invalid JSON')
      err.statusCode = 400
      throw err
    },
  })
  return req
}

describe('malformed JSON stays a 400', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it.each([
    ['leads', leadsHandler],
    ['pipelines', pipelinesHandler],
  ])('POST /api/%s returns 400 with CORS', async (_name, handler) => {
    const res = mockRes()
    await handler(malformedJsonRequest('POST'), res)
    expect(res.statusCode).toBe(400)
    expect(res.body).toEqual({ error: 'Invalid JSON body' })
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
    expect(res.headers['Content-Type']).toBe('application/json')
  })
})
