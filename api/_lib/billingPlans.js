/**
 * KnockScout SaaS plan definitions and entitlement helpers.
 * Keep in sync with knockscout-landing/src/lib/pricing.js and Stripe Price metadata.
 */

export const PLAN_IDS = ['starter', 'growth', 'team', 'business']

export const TRIAL_MS = 2 * 24 * 60 * 60 * 1000

/** Pre-monetization accounts get Business entitlements (no Stripe required). */
export const GRANDFATHER_PLAN = 'business'

/**
 * Accounts created before this instant are grandfathered.
 * Override with BILLING_GRANDFATHER_BEFORE (ISO string).
 */
export function grandfatherCutoffMs() {
  const raw = process.env.BILLING_GRANDFATHER_BEFORE || '2026-10-29T00:00:00.000Z'
  const ms = Date.parse(raw)
  return Number.isFinite(ms) ? ms : Date.parse('2026-10-29T00:00:00.000Z')
}

export function isGrandfatherEligible(record, accountCreatedAt) {
  if (record?.grandfathered === true) return true
  // Paid Stripe customers are not auto-grandfathered — their sub is source of truth.
  if (record?.stripeSubscriptionId) return false

  const cutoff = grandfatherCutoffMs()
  const created = accountCreatedAt ? Date.parse(accountCreatedAt) : NaN
  if (Number.isFinite(created)) {
    return created < cutoff
  }

  // Already touched billing before the cutoff (trial / starter records).
  const trialStarted = record?.trialStartedAt ? Date.parse(record.trialStartedAt) : NaN
  if (Number.isFinite(trialStarted) && trialStarted < cutoff) return true

  const updated = record?.updatedAt ? Date.parse(record.updatedAt) : NaN
  if (Number.isFinite(updated) && updated < cutoff) return true

  // Any pre-existing billing row without a known createdAt is treated as legacy.
  if (record && (record.trialEndsAt || record.trialStartedAt || record.updatedAt)) {
    return true
  }

  return false
}

/** Features gated by plan (everything else is Starter+). */
export const PLAN_FEATURES = {
  starter: {
    quotes: false,
    forms: false,
    reports: false,
    teams: false,
    storageGb: 5,
  },
  growth: {
    quotes: true,
    forms: true,
    reports: true,
    teams: false,
    storageGb: 25,
  },
  team: {
    quotes: true,
    forms: true,
    reports: true,
    teams: true,
    storageGb: 100,
  },
  business: {
    quotes: true,
    forms: true,
    reports: true,
    teams: true,
    storageGb: 500,
  },
}

export const PLAN_LABELS = {
  starter: 'Starter',
  growth: 'Growth',
  team: 'Team',
  business: 'Business',
}

export function normalizePlanId(raw) {
  const id = String(raw || '').toLowerCase().trim()
  return PLAN_IDS.includes(id) ? id : 'starter'
}

export function priceEnvKey(planId, billing) {
  const p = normalizePlanId(planId).toUpperCase()
  const b = billing === 'annual' ? 'ANNUAL' : 'MONTHLY'
  return `STRIPE_PRICE_${p}_${b}`
}

export function resolvePriceId(planId, billing = 'monthly') {
  return process.env[priceEnvKey(planId, billing)] || ''
}

/**
 * Effective plan: active Stripe sub > grandfathered Business > active trial > starter.
 * @param {object|null} billing
 */
export function resolveEffectivePlan(billing) {
  const now = Date.now()
  const status = String(billing?.status || '').toLowerCase()
  const stripePlan = normalizePlanId(billing?.plan)
  if (
    billing?.stripeCustomerId
    && ['active', 'trialing', 'past_due'].includes(status)
    && stripePlan
  ) {
    return {
      plan: stripePlan,
      source: 'stripe',
      status,
      seatQuantity: Math.max(1, Number(billing.seatQuantity) || 1),
      currentPeriodEnd: billing.currentPeriodEnd || null,
      trialEndsAt: billing.trialEndsAt || null,
      grandfathered: false,
    }
  }

  if (billing?.grandfathered === true) {
    return {
      plan: GRANDFATHER_PLAN,
      source: 'grandfathered',
      status: 'active',
      seatQuantity: Math.max(1, Number(billing.seatQuantity) || 1),
      currentPeriodEnd: null,
      trialEndsAt: billing.trialEndsAt || null,
      grandfathered: true,
    }
  }

  const trialEnds = billing?.trialEndsAt ? Date.parse(billing.trialEndsAt) : NaN
  if (Number.isFinite(trialEnds) && trialEnds > now) {
    return {
      plan: 'growth',
      source: 'trial',
      status: 'trialing',
      seatQuantity: 1,
      currentPeriodEnd: null,
      trialEndsAt: billing.trialEndsAt,
      grandfathered: false,
    }
  }

  return {
    plan: 'starter',
    source: billing?.trialEndsAt ? 'expired_trial' : 'default',
    status: 'none',
    seatQuantity: 1,
    currentPeriodEnd: null,
    trialEndsAt: billing?.trialEndsAt || null,
    grandfathered: false,
  }
}

export function planAllows(planId, featureId) {
  const plan = normalizePlanId(planId)
  const feats = PLAN_FEATURES[plan] || PLAN_FEATURES.starter
  return feats[featureId] === true
}

export function entitlementsForPlan(planId) {
  const plan = normalizePlanId(planId)
  return { ...(PLAN_FEATURES[plan] || PLAN_FEATURES.starter) }
}
