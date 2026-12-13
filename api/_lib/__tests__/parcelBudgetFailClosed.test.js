import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../kvBootstrap.js', () => ({
  kvAvailable: true,
  kv: {
    incr: async () => {
      throw new Error('redis down')
    },
    get: async () => null,
  },
}))

import { consumeUpstreamParcelCall } from '../parcelUpstreamBudget.js'

describe('parcel budget fail closed', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('refuses the provider call when the counter cannot increment', async () => {
    const result = await consumeUpstreamParcelCall({ ip: '10.9.0.1', kind: 'tile', day: '2099-01-01' })
    expect(result.allowed).toBe(false)
    expect(result.scope).toBe('monthly')
    expect(result.status).toBe(503)
    expect(result.retryAfter).toBe(60)
  })
})
