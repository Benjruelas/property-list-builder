import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseOpenFreeMapFlag } from '../_lib/mapConfig.js'

vi.mock('../_lib/rateLimit.js', () => ({
  enforceIpRateLimit: async () => false,
}))

const { default: handler } = await import('../map-config.js')

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(key, value) {
      this.headers[key] = value
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
}

describe('parseOpenFreeMapFlag', () => {
  it('defaults on and disables on 0/false/off', () => {
    expect(parseOpenFreeMapFlag(undefined, true)).toBe(true)
    expect(parseOpenFreeMapFlag('0', true)).toBe(false)
    expect(parseOpenFreeMapFlag('off', true)).toBe(false)
  })
})

describe('GET /api/map-config', () => {
  afterEach(() => {
    delete process.env.FLAG_OPENFREEMAP_STREET
  })

  it('enables OpenFreeMap street by default', async () => {
    const res = mockRes()
    await handler({ method: 'GET' }, res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ openFreeMapStreet: true })
  })

  it('disables OpenFreeMap street when FLAG_OPENFREEMAP_STREET=0', async () => {
    process.env.FLAG_OPENFREEMAP_STREET = '0'
    const res = mockRes()
    await handler({ method: 'GET' }, res)
    expect(res.body).toEqual({ openFreeMapStreet: false })
  })

  it('rejects non-GET', async () => {
    const res = mockRes()
    await handler({ method: 'POST' }, res)
    expect(res.statusCode).toBe(405)
  })
})
