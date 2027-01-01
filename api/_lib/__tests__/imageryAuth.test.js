import { beforeEach, describe, expect, it, vi } from 'vitest'

const authenticate = vi.fn()
const fetchMock = vi.fn()

vi.mock('../auth.js', () => ({
  authenticate: (...args) => authenticate(...args),
}))

import solarHandler from '../../solar-imagery.js'
import sentinelHandler from '../../sentinel-imagery.js'
import eagleviewHandler from '../../eagleview-imagery.js'

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; return this },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { return this },
  }
}

const handlers = [
  ['solar-imagery', solarHandler],
  ['sentinel-imagery', sentinelHandler],
  ['eagleview-imagery', eagleviewHandler],
]

describe('imagery routes require a logged-in user', () => {
  beforeEach(() => {
    authenticate.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it.each(handlers)('returns 401 for an anonymous %s request', async (_name, handler) => {
    authenticate.mockResolvedValue({ user: null })
    const res = mockRes()
    await handler({
      method: 'GET',
      headers: {},
      query: { lat: '32.78', lng: '-96.80' },
    }, res)
    expect(res.statusCode).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(handlers)('passes a signed-in %s request through auth', async (_name, handler) => {
    authenticate.mockResolvedValue({ user: { uid: 'user-1', email: 'user@example.com' } })
    const res = mockRes()
    await handler({
      method: 'GET',
      headers: { authorization: 'Bearer token' },
      query: {},
    }, res)
    expect(res.statusCode).toBe(400)
    expect(res.body.error).toMatch(/lat and lng/i)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
