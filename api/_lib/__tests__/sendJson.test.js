import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { sendJson } from '../sendJson.js'

function etagFor(body) {
  const payload = JSON.stringify(body)
  return `W/"${createHash('sha1').update(payload).digest('hex').slice(0, 16)}"`
}

/**
 * Models the Vercel Node helper: res.json() hashes the body and answers
 * If-None-Match with a 304 that drops Access-Control-Allow-Origin.
 */
function vercelLikeResponse(req) {
  const headers = {}
  return {
    req,
    statusCode: 200,
    headers,
    setHeader(name, value) { headers[name.toLowerCase()] = value },
    getHeader(name) { return headers[name.toLowerCase()] },
    removeHeader(name) { delete headers[name.toLowerCase()] },
    status(code) { this.statusCode = code; return this },
    json(body) {
      const payload = JSON.stringify(body)
      const etag = etagFor(body)
      this.setHeader('etag', etag)
      const inm = req.headers['if-none-match']
      if (inm && (inm === etag || inm === '*')) {
        this.statusCode = 304
        delete headers['access-control-allow-origin']
        this.ended = ''
        return this
      }
      this.ended = payload
      return this
    },
    end(payload) { this.ended = payload; return this },
  }
}

describe('sendJson', () => {
  it('stays 200 with CORS and no ETag when If-None-Match matches the body hash', () => {
    const body = { pipelines: [] }
    const req = { headers: { 'if-none-match': etagFor(body) } }
    const viaHelper = vercelLikeResponse(req)
    viaHelper.setHeader('Access-Control-Allow-Origin', '*')
    viaHelper.json(body)
    expect(viaHelper.statusCode).toBe(304)
    expect(viaHelper.headers['access-control-allow-origin']).toBeUndefined()
    expect(viaHelper.headers.etag).toBeTruthy()

    const viaEnd = vercelLikeResponse(req)
    viaEnd.setHeader('Access-Control-Allow-Origin', '*')
    sendJson(viaEnd, 200, body)
    expect(viaEnd.statusCode).toBe(200)
    expect(viaEnd.headers['access-control-allow-origin']).toBe('*')
    expect(viaEnd.headers['content-type']).toBe('application/json')
    expect(viaEnd.headers.etag).toBeUndefined()
    expect(viaEnd.ended).toBe(JSON.stringify(body))
  })

  it('keeps CORS on a 401 and a thrown-path 500', () => {
    for (const status of [401, 500]) {
      const res = vercelLikeResponse({ headers: { 'if-none-match': '*' } })
      res.setHeader('Access-Control-Allow-Origin', '*')
      sendJson(res, status, { error: 'nope' })
      expect(res.statusCode).toBe(status)
      expect(res.headers['access-control-allow-origin']).toBe('*')
      expect(res.headers.etag).toBeUndefined()
    }
  })
})
