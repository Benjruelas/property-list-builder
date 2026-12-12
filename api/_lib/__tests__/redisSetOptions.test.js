import { describe, expect, it } from 'vitest'
import { normalizeNodeRedisSetOptions, wrapNodeRedisSet } from '../redisSetOptions.js'

/**
 * node-redis v5 SET applies only uppercase EX/PX/NX/XX. Lowercase ex/nx are
 * ignored. This double does the same, so a passing test is the adapter
 * actually translating options, not the double being generous.
 */
function createNodeRedisDouble() {
  const records = new Map()
  const calls = []
  const client = {
    async connect() {},
    async hIncrBy() { return 1 },
    async set(key, value, options) {
      const opts = options || {}
      calls.push({ key, value, options: { ...opts } })
      const now = Date.now()
      const current = records.get(key)
      const alive = current && (current.expiresAt == null || current.expiresAt > now)
      if (opts.NX && alive) return null
      if (opts.XX && !alive) return null
      let expiresAt = null
      if (typeof opts.EX === 'number') expiresAt = now + opts.EX * 1000
      else if (typeof opts.PX === 'number') expiresAt = now + opts.PX
      records.set(key, { value, expiresAt })
      return 'OK'
    },
    async get(key) {
      const row = records.get(key)
      if (!row) return null
      if (row.expiresAt != null && row.expiresAt <= Date.now()) {
        records.delete(key)
        return null
      }
      return row.value
    },
    async ttl(key) {
      const row = records.get(key)
      if (!row) return -2
      if (row.expiresAt == null) return -1
      return Math.max(0, Math.ceil((row.expiresAt - Date.now()) / 1000))
    },
  }
  return { client, calls, records }
}

describe('node-redis SET option adapter', () => {
  it('maps ex/px/nx/xx to EX/PX/NX/XX and keeps an already-uppercase lock', () => {
    expect(normalizeNodeRedisSetOptions({ nx: true, ex: 86400 })).toEqual({ NX: true, EX: 86400 })
    expect(normalizeNodeRedisSetOptions({ px: 15000, xx: true })).toEqual({ PX: 15000, XX: true })
    expect(normalizeNodeRedisSetOptions({ NX: true, PX: 15000 })).toEqual({ NX: true, PX: 15000 })
    expect(normalizeNodeRedisSetOptions(undefined)).toBeUndefined()
  })

  it('ignores lowercase ex/nx until the client is wrapped', async () => {
    const { client } = createNodeRedisDouble()
    await client.set('idempotency:leads:1', '1', { nx: true, ex: 86400 })
    await client.set('idempotency:leads:1', '2', { nx: true, ex: 86400 })
    expect(await client.get('idempotency:leads:1')).toBe('2')
    expect(await client.ttl('idempotency:leads:1')).toBe(-1)
  })

  it('sets a TTL and honors NX for idempotency claim options', async () => {
    const { client, calls } = createNodeRedisDouble()
    wrapNodeRedisSet(client)

    const first = await client.set('idempotency:leads:1', '1', { nx: true, ex: 86400 })
    const second = await client.set('idempotency:leads:1', '2', { nx: true, ex: 86400 })

    expect(first).toBe('OK')
    expect(second).toBeNull()
    expect(calls[0].options).toEqual({ NX: true, EX: 86400 })
    expect(await client.get('idempotency:leads:1')).toBe('1')
    const ttl = await client.ttl('idempotency:leads:1')
    expect(ttl).toBeGreaterThan(86390)
    expect(ttl).toBeLessThanOrEqual(86400)
  })

  it('keeps the W031 lock exclusive when NX/PX are already uppercase or lowercase', async () => {
    const { client } = createNodeRedisDouble()
    wrapNodeRedisSet(client)

    const first = await client.set('lock:user_quotes:owner', 'token-a', { NX: true, PX: 15000 })
    const second = await client.set('lock:user_quotes:owner', 'token-b', { nx: true, px: 15000 })

    expect(first).toBe('OK')
    expect(second).toBeNull()
    expect(await client.get('lock:user_quotes:owner')).toBe('token-a')
    const ttl = await client.ttl('lock:user_quotes:owner')
    expect(ttl).toBeGreaterThan(0)
    expect(ttl).toBeLessThanOrEqual(15)
  })
})
