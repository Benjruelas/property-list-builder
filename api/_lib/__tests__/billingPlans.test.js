import { afterEach, describe, expect, it } from 'vitest'
import {
  PLAN_FEATURES,
  isGrandfatherEligible,
  normalizePlanId,
  planAllows,
  resolveEffectivePlan,
} from '../billingPlans.js'

describe('billingPlans', () => {
  const prevCutoff = process.env.BILLING_GRANDFATHER_BEFORE

  afterEach(() => {
    if (prevCutoff === undefined) delete process.env.BILLING_GRANDFATHER_BEFORE
    else process.env.BILLING_GRANDFATHER_BEFORE = prevCutoff
  })

  it('normalizes known plan ids', () => {
    expect(normalizePlanId('Growth')).toBe('growth')
    expect(normalizePlanId('unknown')).toBe('starter')
  })

  it('gates quotes/forms/reports to growth+', () => {
    expect(planAllows('starter', 'quotes')).toBe(false)
    expect(planAllows('growth', 'quotes')).toBe(true)
    expect(planAllows('growth', 'forms')).toBe(true)
    expect(planAllows('growth', 'reports')).toBe(true)
  })

  it('gates teams to team+', () => {
    expect(planAllows('growth', 'teams')).toBe(false)
    expect(planAllows('team', 'teams')).toBe(true)
    expect(planAllows('business', 'teams')).toBe(true)
  })

  it('prefers active stripe over trial', () => {
    const ends = new Date(Date.now() + 60_000).toISOString()
    const result = resolveEffectivePlan({
      plan: 'business',
      status: 'active',
      stripeCustomerId: 'cus_test',
      trialPlan: 'growth',
      trialEndsAt: ends,
    })
    expect(result.plan).toBe('business')
    expect(result.source).toBe('stripe')
  })

  it('uses growth trial when stripe inactive', () => {
    const ends = new Date(Date.now() + 60_000).toISOString()
    const result = resolveEffectivePlan({
      plan: 'starter',
      status: 'none',
      trialPlan: 'growth',
      trialEndsAt: ends,
    })
    expect(result.plan).toBe('growth')
    expect(result.source).toBe('trial')
  })

  it('prefers grandfathered business over trial', () => {
    const ends = new Date(Date.now() + 60_000).toISOString()
    const result = resolveEffectivePlan({
      plan: 'business',
      status: 'active',
      grandfathered: true,
      trialEndsAt: ends,
    })
    expect(result.plan).toBe('business')
    expect(result.source).toBe('grandfathered')
    expect(result.grandfathered).toBe(true)
  })

  it('falls back to starter after trial', () => {
    expect(
      resolveEffectivePlan({
        plan: 'starter',
        status: 'none',
        trialPlan: 'growth',
        trialEndsAt: new Date(Date.now() - 1000).toISOString(),
      }).plan,
    ).toBe('starter')
  })

  it('marks pre-cutoff accounts as grandfather eligible', () => {
    process.env.BILLING_GRANDFATHER_BEFORE = '2026-10-29T00:00:00.000Z'
    expect(isGrandfatherEligible(null, '2026-10-01T12:00:00.000Z')).toBe(true)
    expect(isGrandfatherEligible(null, '2026-10-30T12:00:00.000Z')).toBe(false)
  })

  it('marks existing pre-cutoff trial records as grandfather eligible', () => {
    process.env.BILLING_GRANDFATHER_BEFORE = '2026-10-29T00:00:00.000Z'
    expect(
      isGrandfatherEligible({
        trialStartedAt: '2026-10-20T00:00:00.000Z',
        trialEndsAt: '2026-10-22T00:00:00.000Z',
      }, null),
    ).toBe(true)
  })

  it('exposes storage ladder', () => {
    expect(PLAN_FEATURES.starter.storageGb).toBe(5)
    expect(PLAN_FEATURES.growth.storageGb).toBe(25)
    expect(PLAN_FEATURES.team.storageGb).toBe(100)
    expect(PLAN_FEATURES.business.storageGb).toBe(500)
  })
})
