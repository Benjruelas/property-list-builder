import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../kvOps.js', () => ({
  kvHGet: vi.fn(async () => '4'),
  kvHIncrBy: vi.fn(),
}))

const { parseClientDataVersion, replyIfClientHasCurrentVersion } = await import('../dataVersion.js')

function mockRes() {
  const headers = {}
  return {
    headers,
    setHeader(name, value) { headers[name] = value },
    getHeader(name) { return headers[name] },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}

describe('data version header', () => {
  const env = { ...process.env }

  afterEach(() => {
    process.env = { ...env }
  })

  it('reads the custom header and query, and ignores If-None-Match', () => {
    expect(parseClientDataVersion({
      headers: { 'if-none-match': '"9"', 'x-data-version': '4' },
    })).toBe('4')
    expect(parseClientDataVersion({
      headers: { 'if-none-match': '"9"' },
      query: { dataVersion: '3' },
    })).toBe('3')
    expect(parseClientDataVersion({ headers: { 'if-none-match': '"9"' } })).toBe(null)
  })

  it('answers a matching version with 200 and does not set ETag', async () => {
    process.env.FLAG_VERSIONED_POLL = '1'
    const res = mockRes()
    const sent = await replyIfClientHasCurrentVersion(
      res,
      { headers: { 'x-data-version': '4' } },
      'dataver:pipelines',
      'uid-1',
    )
    expect(sent).toBe(true)
    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ notModified: true })
    expect(res.headers['X-Data-Version']).toBe('4')
    expect(res.headers.ETag).toBeUndefined()
    expect(res.headers.etag).toBeUndefined()
  })

  it('keeps the full response path when the version differs', async () => {
    process.env.FLAG_VERSIONED_POLL = '1'
    const res = mockRes()
    const sent = await replyIfClientHasCurrentVersion(
      res,
      { headers: { 'x-data-version': '3' } },
      'dataver:leads',
      'uid-1',
    )
    expect(sent).toBe(false)
    expect(res.body).toBeUndefined()
    expect(res.headers['X-Data-Version']).toBe('4')
  })
})
