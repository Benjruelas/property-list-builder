import { beforeEach, describe, expect, it, vi } from 'vitest'

const redis = vi.hoisted(() => {
  const records = new Map()
  const calls = []
  const client = {
    async connect() {},
    async hIncrBy() { return 1 },
    async incr(key) {
      const row = records.get(key)
      const count = Number(row?.value || 0) + 1
      records.set(key, { value: count, expiresAt: row?.expiresAt ?? null })
      return count
    },
    async decr(key) {
      const row = records.get(key)
      const count = Math.max(0, Number(row?.value || 0) - 1)
      records.set(key, { value: count, expiresAt: row?.expiresAt ?? null })
      return count
    },
    async expire() {},
    async get(key) {
      const row = records.get(key)
      if (!row) return null
      if (row.expiresAt != null && row.expiresAt <= Date.now()) return null
      return row.value
    },
    async set(key, value, options) {
      const opts = options || {}
      calls.push({ key, value, options: { ...opts } })
      const now = Date.now()
      const current = records.get(key)
      const alive = current && (current.expiresAt == null || current.expiresAt > now)
      if (opts.NX && alive) return null
      let expiresAt = null
      if (typeof opts.EX === 'number') expiresAt = now + opts.EX * 1000
      records.set(key, { value, expiresAt })
      return 'OK'
    },
    async ttl(key) {
      const row = records.get(key)
      if (!row) return -2
      if (row.expiresAt == null) return -1
      return Math.max(0, Math.ceil((row.expiresAt - Date.now()) / 1000))
    },
  }
  return { client, calls, records }
})

vi.mock('../kvBootstrap.js', () => ({
  kvAvailable: true,
  kv: redis.client,
}))

import { consumeUpstreamParcelCall, resetUpstreamBudgetState } from '../parcelUpstreamBudget.js'

describe('parcel budget warning flag TTL', () => {
  beforeEach(() => {
    redis.records.clear()
    redis.calls.length = 0
    resetUpstreamBudgetState()
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '2')
    vi.stubEnv('PARCEL_TILE_DAILY_CAP', '100')
    vi.stubEnv('PARCEL_TILE_IP_DAILY_CAP', '100')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('stores the warning flag with uppercase NX/EX so node-redis sets a TTL', async () => {
    const result = await consumeUpstreamParcelCall({
      ip: '203.0.113.8',
      kind: 'tile',
      day: '2099-05-01',
    })
    expect(result.allowed).toBe(true)
    const flag = redis.calls.find((call) => String(call.key).includes(':warn:'))
    expect(flag).toBeTruthy()
    expect(flag.options).toEqual({ NX: true, EX: 40 * 86400 })
    const ttl = await redis.client.ttl(flag.key)
    expect(ttl).toBeGreaterThan(40 * 86400 - 5)
    expect(ttl).toBeLessThanOrEqual(40 * 86400)
  })
})
