import { beforeEach, describe, expect, it, vi } from 'vitest'

const { calls, records } = vi.hoisted(() => {
  const calls = []
  const records = new Map()
  return { calls, records }
})

vi.mock('../kvBootstrap.js', () => ({
  kvAvailable: true,
  kv: {
    async connect() {},
    async hIncrBy() { return 1 },
    async set(key, value, options = {}) {
      calls.push({ key, options: { ...options } })
      const now = Date.now()
      const current = records.get(key)
      const alive = current && (current.expiresAt == null || current.expiresAt > now)
      if (options.NX && alive) return null
      let expiresAt = null
      if (typeof options.PX === 'number') expiresAt = now + options.PX
      else if (typeof options.EX === 'number') expiresAt = now + options.EX * 1000
      records.set(key, { value, expiresAt })
      return 'OK'
    },
  },
}))

import { kvSetNxPx } from '../kvOps.js'

describe('kvSetNxPx on a node-redis client', () => {
  beforeEach(() => {
    calls.length = 0
    records.clear()
  })

  it('sends uppercase NX and PX, and the second lock does not replace the first', async () => {
    const first = await kvSetNxPx('lock:user_quotes:owner', 'token-a', 15000)
    const second = await kvSetNxPx('lock:user_quotes:owner', 'token-b', 15000)

    expect(first).toBe(true)
    expect(second).toBe(false)
    expect(calls[0].options).toEqual({ NX: true, PX: 15000 })
    expect(calls[1].options).toEqual({ NX: true, PX: 15000 })
    expect(records.get('lock:user_quotes:owner').value).toBe('token-a')
    expect(records.get('lock:user_quotes:owner').expiresAt).toBeGreaterThan(Date.now())
  })
})
