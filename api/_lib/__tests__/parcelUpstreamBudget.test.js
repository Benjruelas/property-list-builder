import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../kvBootstrap.js', () => ({ kv: null, kvAvailable: false }))

import {
  consumeParcelLookup,
  consumeUpstreamParcelCall,
  readUpstreamUsage,
  resetUpstreamBudgetState,
  secondsUntilNextDay,
  secondsUntilNextMonth,
  sendParcelBudgetDenied,
  upstreamDay,
  upstreamLimits,
  upstreamMonth,
} from '../parcelUpstreamBudget.js'

describe('parcel upstream budget', () => {
  beforeEach(() => {
    resetUpstreamBudgetState()
    vi.stubEnv('PARCEL_MONTHLY_CAP', '1000')
    vi.stubEnv('PARCEL_DAILY_CAP', '5')
    vi.stubEnv('PARCEL_IP_DAILY_CAP', '10')
    vi.stubEnv('PARCEL_LOOKUP_MONTHLY_CAP', '')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('defaults to 19000 a month, 1500 a day, and 300 per address', () => {
    vi.stubEnv('PARCEL_MONTHLY_CAP', '')
    vi.stubEnv('PARCEL_DAILY_CAP', '')
    vi.stubEnv('PARCEL_IP_DAILY_CAP', '')
    expect(upstreamLimits()).toEqual({ monthly: 19000, daily: 1500, ip: 300 })
  })

  it('uses the America/Chicago calendar for the month and the day', () => {
    expect(upstreamDay(new Date('2026-07-01T03:30:00Z'))).toBe('2026-06-30')
    expect(upstreamMonth(new Date('2026-07-01T03:30:00Z'))).toBe('2026-06')
    expect(upstreamMonth(new Date('2026-01-01T05:30:00Z'))).toBe('2025-12')
    const afternoon = new Date('2026-06-15T18:00:00.000Z')
    expect(secondsUntilNextDay(afternoon)).toBe(11 * 3600)
    expect(secondsUntilNextMonth(afternoon)).toBe(15 * 86400 + 11 * 3600)
  })

  it('counts provider calls per day and warns near the daily budget', async () => {
    const day = '2099-06-01'
    const counts = []
    for (let i = 0; i < 5; i += 1) {
      const result = await consumeUpstreamParcelCall({ ip: '10.0.0.1', kind: 'tile', day })
      expect(result.allowed).toBe(true)
      counts.push(result.dailyCount)
    }
    expect(counts).toEqual([1, 2, 3, 4, 5])
    expect(console.warn).toHaveBeenCalledTimes(1)
    const blocked = await consumeUpstreamParcelCall({ ip: '10.0.0.8', kind: 'tile', day })
    expect(blocked.allowed).toBe(false)
    expect(blocked.scope).toBe('daily')
    expect(blocked.status).toBe(429)
    const usage = await readUpstreamUsage({ day, month: '2099-06' })
    expect(usage.dailyCount).toBe(5)
    expect(usage.monthlyCount).toBe(5)
  })

  it('stops one address before the daily budget is spent', async () => {
    vi.stubEnv('PARCEL_DAILY_CAP', '20')
    vi.stubEnv('PARCEL_IP_DAILY_CAP', '2')
    const day = '2099-06-02'
    expect((await consumeUpstreamParcelCall({ ip: '10.1.0.1', kind: 'bbox', day })).allowed).toBe(true)
    expect((await consumeUpstreamParcelCall({ ip: '10.1.0.1', kind: 'tile', day })).allowed).toBe(true)
    const blocked = await consumeUpstreamParcelCall({ ip: '10.1.0.1', kind: 'bbox', day })
    expect(blocked.allowed).toBe(false)
    expect(blocked.scope).toBe('ip')
    expect(blocked.status).toBe(429)
    const other = await consumeUpstreamParcelCall({ ip: '10.1.0.2', kind: 'bbox', day })
    expect(other.allowed).toBe(true)
    expect((await readUpstreamUsage({ day, month: '2099-06' })).monthlyCount).toBe(3)
  })

  it('hard-stops at the monthly cap and does not count the refusal', async () => {
    vi.stubEnv('PARCEL_MONTHLY_CAP', '3')
    vi.stubEnv('PARCEL_DAILY_CAP', '50')
    const day = '2099-07-01'
    const counts = []
    for (let i = 0; i < 3; i += 1) {
      const result = await consumeUpstreamParcelCall({
        ip: `10.2.0.${i}`,
        kind: i % 2 === 0 ? 'tile' : 'bbox',
        day,
      })
      expect(result.allowed).toBe(true)
      counts.push(result.count)
    }
    expect(counts).toEqual([1, 2, 3])
    const blocked = await consumeUpstreamParcelCall({ ip: '10.2.0.9', kind: 'tile', day })
    expect(blocked.allowed).toBe(false)
    expect(blocked.scope).toBe('monthly')
    expect(blocked.status).toBe(503)
    expect(blocked.retryAfter).toBeGreaterThanOrEqual(60)
    const usage = await readUpstreamUsage({ day, month: '2099-07' })
    expect(usage.monthlyCount).toBe(3)
    expect(usage.monthlyCap).toBe(3)
    expect(usage.timeZone).toBe('America/Chicago')
  })

  it('refunds the monthly counter when the daily cap stops the call', async () => {
    vi.stubEnv('PARCEL_MONTHLY_CAP', '100')
    vi.stubEnv('PARCEL_DAILY_CAP', '2')
    const day = '2099-08-01'
    expect((await consumeUpstreamParcelCall({ ip: '10.3.0.1', kind: 'tile', day })).allowed).toBe(true)
    expect((await consumeUpstreamParcelCall({ ip: '10.3.0.2', kind: 'bbox', day })).allowed).toBe(true)
    const blocked = await consumeUpstreamParcelCall({ ip: '10.3.0.3', kind: 'tile', day })
    expect(blocked.scope).toBe('daily')
    expect((await readUpstreamUsage({ day, month: '2099-08' })).monthlyCount).toBe(2)
    expect((await readUpstreamUsage({ day, month: '2099-08' })).dailyCount).toBe(2)
  })

  it('warns once at 50, 80, and 95 percent of the month', async () => {
    vi.stubEnv('PARCEL_MONTHLY_CAP', '20')
    vi.stubEnv('PARCEL_DAILY_CAP', '100')
    vi.stubEnv('PARCEL_IP_DAILY_CAP', '100')
    const day = '2099-09-01'
    for (let i = 0; i < 20; i += 1) {
      const result = await consumeUpstreamParcelCall({ ip: '10.4.0.1', kind: 'tile', day })
      expect(result.allowed).toBe(true)
    }
    const messages = console.warn.mock.calls.map((call) => String(call[0]))
    expect(messages.filter((line) => line.includes('reached 50%'))).toHaveLength(1)
    expect(messages.filter((line) => line.includes('reached 80%'))).toHaveLength(1)
    expect(messages.filter((line) => line.includes('reached 95%'))).toHaveLength(1)
    await consumeUpstreamParcelCall({ ip: '10.4.0.2', kind: 'bbox', day: '2099-09-02' })
    expect(console.warn.mock.calls.map((call) => String(call[0])).filter((line) => line.includes('reached'))).toHaveLength(3)
  })

  it('sends a no-store cap response with CORS and Retry-After', () => {
    const headers = {}
    const res = {
      statusCode: 200,
      body: null,
      setHeader(key, value) { headers[key] = value },
      removeHeader() {},
      end() {},
    }
    sendParcelBudgetDenied(res, { scope: 'monthly', retryAfter: 120, status: 503 })
    expect(res.statusCode).toBe(503)
    expect(res.body).toEqual({
      error: 'Parcel data is temporarily unavailable.',
      code: 'parcel_budget',
      scope: 'monthly',
      retryAfter: 120,
    })
    expect(headers['Access-Control-Allow-Origin']).toBe('*')
    expect(headers['Retry-After']).toBe('120')
    expect(headers['Cache-Control']).toBe('private, no-store')
    expect(headers['CDN-Cache-Control']).toBe('no-store')
  })

  it('counts point lookups on their own keys and does not cap them unless configured', async () => {
    const day = '2099-11-02'
    expect((await consumeParcelLookup({ day })).allowed).toBe(true)
    expect((await consumeParcelLookup({ day })).allowed).toBe(true)
    const usage = await readUpstreamUsage({ day, month: '2099-11' })
    expect(usage.lookupMonthlyCount).toBe(2)
    expect(usage.lookupDailyCount).toBe(2)
    expect(usage.lookupMonthlyCap).toBeNull()
    expect(usage.monthlyCount).toBe(0)
  })

  it('stops lookups at PARCEL_LOOKUP_MONTHLY_CAP and does not count the refusal', async () => {
    vi.stubEnv('PARCEL_LOOKUP_MONTHLY_CAP', '1')
    const day = '2099-11-03'
    expect((await consumeParcelLookup({ day })).allowed).toBe(true)
    const blocked = await consumeParcelLookup({ day })
    expect(blocked.allowed).toBe(false)
    expect(blocked.status).toBe(503)
    expect(blocked.scope).toBe('lookup')
    const usage = await readUpstreamUsage({ day, month: '2099-11' })
    expect(usage.lookupMonthlyCount).toBe(1)
    expect(usage.lookupDailyCount).toBe(1)
    expect(usage.lookupMonthlyCap).toBe(1)
  })
})
