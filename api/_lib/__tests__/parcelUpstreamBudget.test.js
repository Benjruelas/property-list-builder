import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../kvBootstrap.js', () => ({ kv: null, kvAvailable: false }))

import {
  budgetFromUpstream429,
  consumeMeter,
  consumeParcelLookup,
  consumeUpstreamParcelCall,
  exhaustedMeterFromBody,
  latchMeterExhausted,
  providerDay,
  providerMonth,
  readUpstreamUsage,
  resetUpstreamBudgetState,
  secondsUntilNextMonth,
  seedMeterCount,
  sendParcelBudgetDenied,
  upstreamLimits,
} from '../parcelUpstreamBudget.js'

describe('parcel upstream budget', () => {
  beforeEach(() => {
    resetUpstreamBudgetState()
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '')
    vi.stubEnv('PARCEL_TILE_DAILY_CAP', '')
    vi.stubEnv('PARCEL_TILE_IP_DAILY_CAP', '')
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '')
    vi.stubEnv('PARCEL_DETAILS_DAILY_CAP', '')
    vi.stubEnv('PARCEL_DETAILS_IP_DAILY_CAP', '')
    vi.stubEnv('PARCEL_QUERY_MONTHLY_CAP', '')
    vi.stubEnv('PARCEL_QUERY_DAILY_CAP', '')
    vi.stubEnv('PARCEL_QUERY_IP_DAILY_CAP', '')
    vi.stubEnv('PARCEL_TILE_MONTH_OFFSET', '')
    vi.stubEnv('PARCEL_DETAILS_MONTH_OFFSET', '')
    vi.stubEnv('PARCEL_QUERY_MONTH_OFFSET', '')
    vi.stubEnv('PARCEL_OFFSET_MONTH', '')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('defaults to the three public Pro meters, 5% under each allowance', () => {
    expect(upstreamLimits()).toEqual({
      tile: { meter: 'tile', monthly: 95000, daily: 7500, ip: 1500, offset: 0 },
      details: { meter: 'details', monthly: 19000, daily: 1500, ip: 300, offset: 0 },
      query: { meter: 'query', monthly: 9500, daily: 750, ip: 150, offset: 0 },
    })
  })

  it('rolls the month at 00:05 UTC on the 1st and leaves the previous minute in the prior month', () => {
    expect(providerMonth(new Date('2026-01-01T00:04:59.000Z'))).toBe('2025-12')
    expect(providerMonth(new Date('2026-01-01T00:05:00.000Z'))).toBe('2026-01')
    expect(providerDay(new Date('2026-01-01T00:04:59.000Z'))).toBe('2026-01-01')
    const justBefore = new Date('2026-02-01T00:04:30.000Z')
    expect(secondsUntilNextMonth(justBefore)).toBe(60)
    const afternoon = new Date('2026-06-15T18:00:00.000Z')
    expect(providerMonth(afternoon)).toBe('2026-06')
    expect(secondsUntilNextMonth(afternoon)).toBeGreaterThan(15 * 86400)
  })

  it('keeps tile, details, and query counters independent', async () => {
    const day = '2099-06-01'
    expect((await consumeMeter('tile', { ip: '10.0.0.1', day })).allowed).toBe(true)
    expect((await consumeMeter('details', { ip: '10.0.0.1', day })).allowed).toBe(true)
    expect((await consumeUpstreamParcelCall({ ip: '10.0.0.1', kind: 'bbox', day })).allowed).toBe(true)
    const usage = await readUpstreamUsage({ day, month: '2099-06' })
    expect(usage.tile.monthlyCount).toBe(1)
    expect(usage.details.monthlyCount).toBe(1)
    expect(usage.query.monthlyCount).toBe(1)
    expect(usage.reset).toBe('00:05 UTC on the 1st')
  })

  it('stops one meter at its monthly cap without blocking the others', async () => {
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '1')
    vi.stubEnv('PARCEL_TILE_DAILY_CAP', '50')
    const day = '2099-07-01'
    expect((await consumeMeter('tile', { ip: '10.2.0.1', day })).allowed).toBe(true)
    const blocked = await consumeMeter('tile', { ip: '10.2.0.2', day })
    expect(blocked.allowed).toBe(false)
    expect(blocked.meter).toBe('tile')
    expect(blocked.scope).toBe('monthly')
    expect(blocked.status).toBe(503)
    expect((await consumeMeter('query', { ip: '10.2.0.2', day })).allowed).toBe(true)
    const usage = await readUpstreamUsage({ day, month: '2099-07' })
    expect(usage.tile.monthlyCount).toBe(1)
    expect(usage.query.monthlyCount).toBe(1)
  })

  it('scales the daily and per-address guards per meter', async () => {
    vi.stubEnv('PARCEL_QUERY_DAILY_CAP', '20')
    vi.stubEnv('PARCEL_QUERY_IP_DAILY_CAP', '2')
    const day = '2099-06-02'
    expect((await consumeUpstreamParcelCall({ ip: '10.1.0.1', kind: 'bbox', day })).allowed).toBe(true)
    expect((await consumeUpstreamParcelCall({ ip: '10.1.0.1', kind: 'bbox', day })).allowed).toBe(true)
    const blocked = await consumeUpstreamParcelCall({ ip: '10.1.0.1', kind: 'bbox', day })
    expect(blocked.scope).toBe('ip')
    expect(blocked.meter).toBe('query')
    expect(blocked.status).toBe(429)
    expect((await consumeMeter('tile', { ip: '10.1.0.1', day })).allowed).toBe(true)
    expect((await consumeUpstreamParcelCall({ ip: '10.1.0.2', kind: 'bbox', day })).allowed).toBe(true)
  })

  it('adds PARCEL_DETAILS_MONTH_OFFSET before comparing to the cap', async () => {
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '3')
    vi.stubEnv('PARCEL_DETAILS_MONTH_OFFSET', '3')
    vi.stubEnv('PARCEL_OFFSET_MONTH', '2099-11')
    const blocked = await consumeParcelLookup({ day: '2099-11-02' })
    expect(blocked.allowed).toBe(false)
    expect(blocked.meter).toBe('details')
    const usage = await readUpstreamUsage({ day: '2099-11-02', month: '2099-11' })
    expect(usage.details.monthlyCount).toBe(3)
    expect(usage.details.offset).toBe(3)
    expect(usage.details.storedCount).toBe(0)
  })

  it('keeps a December offset out of January, including the 00:05 UTC reset', async () => {
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '19000')
    vi.stubEnv('PARCEL_DETAILS_MONTH_OFFSET', '27532')
    vi.stubEnv('PARCEL_OFFSET_MONTH', '2026-12')
    const stillDecember = new Date('2027-01-01T00:04:59.000Z')
    const january = new Date('2027-01-01T00:05:00.000Z')
    expect(providerMonth(stillDecember)).toBe('2026-12')
    expect(providerMonth(january)).toBe('2027-01')
    expect((await consumeParcelLookup({ now: stillDecember })).allowed).toBe(false)
    const open = await consumeParcelLookup({ now: january })
    expect(open.allowed).toBe(true)
    const usage = await readUpstreamUsage({ now: january })
    expect(usage.month).toBe('2027-01')
    expect(usage.offsetMonth).toBe('2026-12')
    expect(usage.details.offset).toBe(0)
    expect(usage.details.monthlyCount).toBe(1)
    const december = await readUpstreamUsage({ now: stillDecember })
    expect(december.month).toBe('2026-12')
    expect(december.details.offset).toBe(27532)
    expect(december.details.storedCount).toBe(0)
  })

  it('treats a missing PARCEL_OFFSET_MONTH as 2026-12 when an offset is set', async () => {
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '19000')
    vi.stubEnv('PARCEL_DETAILS_MONTH_OFFSET', '27532')
    const blocked = await consumeParcelLookup({ month: '2026-12', day: '2026-12-15' })
    expect(blocked.allowed).toBe(false)
    const open = await consumeParcelLookup({ month: '2027-01', day: '2027-01-01' })
    expect(open.allowed).toBe(true)
  })

  it('seeds the stored counter from an admin write', async () => {
    vi.stubEnv('PARCEL_QUERY_MONTHLY_CAP', '10')
    await seedMeterCount('query', 10, { month: '2099-04', day: '2099-04-02' })
    const blocked = await consumeMeter('query', { day: '2099-04-02' })
    expect(blocked.allowed).toBe(false)
    const usage = await readUpstreamUsage({ day: '2099-04-02', month: '2099-04' })
    expect(usage.query.storedCount).toBe(10)
    expect(usage.query.monthlyCount).toBe(10)
  })

  it('latches only when a 429 body names the spent meter', async () => {
    vi.stubEnv('PARCEL_DETAILS_MONTHLY_CAP', '50')
    expect(exhaustedMeterFromBody('<html>slow down</html>')).toBeNull()
    expect(exhaustedMeterFromBody(JSON.stringify({ error: 'rate limit' }))).toBeNull()
    expect(exhaustedMeterFromBody(JSON.stringify({
      error: 'This key is over its monthly PARCEL_QUERY limit.',
      meter: 'PARCEL_QUERY',
    }))).toBe('query')

    const burst = await budgetFromUpstream429('not json', 'details')
    expect(burst.latched).toBe(false)
    expect(burst.budget.scope).toBe('burst')
    expect(burst.budget.retryAfter).toBe(60)
    expect((await consumeParcelLookup({ day: '2099-08-01' })).allowed).toBe(true)

    const spent = await budgetFromUpstream429(
      JSON.stringify({ meter: 'PARCEL_DETAILS', error: 'over its monthly limit' }),
      'details',
    )
    expect(spent.latched).toBe(true)
    expect(spent.budget.scope).toBe('monthly')
    expect((await consumeParcelLookup({ month: '2099-08', day: '2099-08-02' })).allowed).toBe(true)
    expect((await consumeParcelLookup()).allowed).toBe(false)
  })

  it('latches a meter at its cap after an upstream 429', async () => {
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '100')
    await consumeMeter('tile', { ip: '10.8.0.1', day: '2099-03-01' })
    await latchMeterExhausted('tile', { month: '2099-03' })
    const blocked = await consumeMeter('tile', { ip: '10.8.0.2', day: '2099-03-01' })
    expect(blocked.allowed).toBe(false)
    expect(blocked.scope).toBe('monthly')
    const usage = await readUpstreamUsage({ day: '2099-03-01', month: '2099-03' })
    expect(usage.tile.monthlyCount).toBe(100)
    expect((await consumeMeter('details', { day: '2099-03-01' })).allowed).toBe(true)
  })

  it('warns once at 50, 80, and 95 percent of one meter', async () => {
    vi.stubEnv('PARCEL_TILE_MONTHLY_CAP', '20')
    vi.stubEnv('PARCEL_TILE_DAILY_CAP', '100')
    vi.stubEnv('PARCEL_TILE_IP_DAILY_CAP', '100')
    const day = '2099-09-01'
    for (let i = 0; i < 20; i += 1) {
      expect((await consumeMeter('tile', { ip: '10.4.0.1', day })).allowed).toBe(true)
    }
    const messages = console.warn.mock.calls.map((call) => String(call[0]))
    expect(messages.filter((line) => line.includes('tile usage reached 50%'))).toHaveLength(1)
    expect(messages.filter((line) => line.includes('tile usage reached 80%'))).toHaveLength(1)
    expect(messages.filter((line) => line.includes('tile usage reached 95%'))).toHaveLength(1)
  })

  it('sends a no-store cap response with CORS, the meter, and Retry-After', () => {
    const headers = {}
    const res = {
      statusCode: 200,
      body: null,
      setHeader(key, value) { headers[key] = value },
      removeHeader() {},
      end() {},
    }
    sendParcelBudgetDenied(res, { meter: 'details', scope: 'monthly', retryAfter: 120, status: 503 })
    expect(res.statusCode).toBe(503)
    expect(res.body).toEqual({
      error: 'More details are unavailable right now.',
      code: 'parcel_budget',
      scope: 'monthly',
      meter: 'details',
      retryAfter: 120,
    })
    expect(headers['Access-Control-Allow-Origin']).toBe('*')
    expect(headers['Retry-After']).toBe('120')
    expect(headers['Cache-Control']).toBe('private, no-store')
  })
})
