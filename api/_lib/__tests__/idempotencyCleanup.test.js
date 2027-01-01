import { describe, expect, it } from 'vitest'
import {
  idempotencyCleanupAction,
  idempotencyExpireSeconds,
} from '../idempotencyCleanup.js'

describe('idempotency key cleanup', () => {
  it('deletes keys idle for at least 24h and sets a remaining TTL on younger ones', () => {
    expect(idempotencyCleanupAction('idempotency-res:leads:old', { ttl: -1, idleSec: 90000 })).toBe('delete')
    expect(idempotencyCleanupAction('idempotency:leads:old', { ttl: -1, idleSec: 86400 })).toBe('delete')
    expect(idempotencyCleanupAction('idempotency-res:leads:new', { ttl: -1, idleSec: 100 })).toBe('expire')
    expect(idempotencyExpireSeconds(100)).toBe(86300)
    expect(idempotencyCleanupAction('idempotency-res:leads:ok', { ttl: 400, idleSec: 100 })).toBe('skip')
  })

  it('does not touch other keys or keys whose age is unknown', () => {
    expect(idempotencyCleanupAction('user_leads', { ttl: -1, idleSec: 999999 })).toBe('skip')
    expect(idempotencyCleanupAction('lock:user_quotes:owner', { ttl: -1, idleSec: 999999 })).toBe('skip')
    expect(idempotencyCleanupAction('idempotency-res:leads:mystery', { ttl: -1, idleSec: Number.NaN })).toBe('skip')
  })

  it('deletes every no-TTL idempotency key only when that flag is set', () => {
    expect(idempotencyCleanupAction('idempotency-res:leads:new', {
      ttl: -1,
      idleSec: 10,
      deleteAllNoTtl: true,
    })).toBe('delete')
    expect(idempotencyCleanupAction('idempotency-res:leads:ok', {
      ttl: 400,
      idleSec: 10,
      deleteAllNoTtl: true,
    })).toBe('skip')
  })
})
