import { kv, kvAvailable } from './kvBootstrap.js'
import { sendJson } from './sendJson.js'
import {
  TRIAL_MS,
  GRANDFATHER_PLAN,
  normalizePlanId,
  resolveEffectivePlan,
  entitlementsForPlan,
  isGrandfatherEligible,
} from './billingPlans.js'

function billingKey(uid) {
  return `user_billing_${uid}`
}

function customerMapKey(customerId) {
  return `stripe_customer_${customerId}`
}

export async function getBillingRecord(uid) {
  if (!kvAvailable || !kv || !uid) return null
  try {
    const raw = await kv.get(billingKey(uid))
    if (!raw) return null
    return typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch (e) {
    console.warn('billing get failed', e.message)
    return null
  }
}

export async function saveBillingRecord(uid, record) {
  if (!kvAvailable || !kv || !uid) return
  try {
    const next = {
      ...record,
      uid,
      updatedAt: new Date().toISOString(),
    }
    await kv.set(billingKey(uid), JSON.stringify(next))
    if (next.stripeCustomerId) {
      await kv.set(customerMapKey(next.stripeCustomerId), uid)
    }
  } catch (e) {
    console.warn('billing save failed', e.message)
  }
}

export async function uidForStripeCustomer(customerId) {
  if (!kvAvailable || !kv || !customerId) return null
  try {
    return await kv.get(customerMapKey(customerId))
  } catch {
    return null
  }
}

/**
 * Initialize billing for a user:
 * - Pre-cutoff accounts → grandfathered Business (full entitlements)
 * - Existing trial/starter records for those accounts → migrate to grandfathered
 * - New accounts → 2-day Growth trial (no card)
 *
 * @param {string} uid
 * @param {string|null} email
 * @param {{ accountCreatedAt?: string|null }} [opts]
 */
export async function ensureTrialStarted(uid, email, opts = {}) {
  const accountCreatedAt = opts.accountCreatedAt || null
  let record = await getBillingRecord(uid)

  // Active Stripe subscription wins — leave alone.
  const status = String(record?.status || '').toLowerCase()
  if (
    record?.stripeSubscriptionId
    && record?.stripeCustomerId
    && ['active', 'trialing', 'past_due'].includes(status)
  ) {
    return record
  }

  if (record?.grandfathered === true) {
    return record
  }

  if (isGrandfatherEligible(record, accountCreatedAt)) {
    const now = new Date().toISOString()
    record = {
      ...(record || {}),
      uid,
      email: email || record?.email || null,
      plan: GRANDFATHER_PLAN,
      status: 'active',
      grandfathered: true,
      grandfatheredAt: record?.grandfatheredAt || now,
      seatQuantity: Math.max(1, Number(record?.seatQuantity) || 1),
      stripeCustomerId: record?.stripeCustomerId || null,
      stripeSubscriptionId: null,
      currentPeriodEnd: null,
      trialPlan: record?.trialPlan || null,
      trialEndsAt: record?.trialEndsAt || null,
      trialStartedAt: record?.trialStartedAt || null,
    }
    await saveBillingRecord(uid, record)
    return record
  }

  if (record?.trialEndsAt || record?.stripeSubscriptionId) {
    return record
  }

  const now = new Date()
  record = {
    uid,
    email: email || null,
    plan: 'starter',
    status: 'none',
    grandfathered: false,
    trialPlan: 'growth',
    trialEndsAt: new Date(now.getTime() + TRIAL_MS).toISOString(),
    trialStartedAt: now.toISOString(),
    seatQuantity: 1,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    currentPeriodEnd: null,
  }
  await saveBillingRecord(uid, record)
  return record
}

export function publicBillingView(record) {
  const effective = resolveEffectivePlan(record)
  return {
    plan: effective.plan,
    source: effective.source,
    status: effective.status,
    seatQuantity: effective.seatQuantity,
    currentPeriodEnd: effective.currentPeriodEnd,
    trialEndsAt: effective.trialEndsAt,
    entitlements: entitlementsForPlan(effective.plan),
    stripeCustomerId: record?.stripeCustomerId || null,
    hasSubscription: Boolean(record?.stripeSubscriptionId),
    grandfathered: effective.grandfathered === true || record?.grandfathered === true,
  }
}

export async function applySubscriptionToUser(uid, {
  plan,
  status,
  seatQuantity,
  stripeCustomerId,
  stripeSubscriptionId,
  currentPeriodEnd,
  email,
}) {
  const prev = (await getBillingRecord(uid)) || { uid }
  const next = {
    ...prev,
    uid,
    email: email || prev.email || null,
    plan: normalizePlanId(plan),
    status: status || 'active',
    seatQuantity: Math.max(1, Number(seatQuantity) || 1),
    stripeCustomerId: stripeCustomerId || prev.stripeCustomerId || null,
    stripeSubscriptionId: stripeSubscriptionId || prev.stripeSubscriptionId || null,
    currentPeriodEnd: currentPeriodEnd || null,
  }
  await saveBillingRecord(uid, next)
  return next
}

export async function clearSubscriptionKeepTrial(uid) {
  const prev = (await getBillingRecord(uid)) || { uid }
  const next = {
    ...prev,
    plan: 'starter',
    status: 'canceled',
    stripeSubscriptionId: null,
    seatQuantity: 1,
    currentPeriodEnd: null,
  }
  await saveBillingRecord(uid, next)
  return next
}

const FEATURE_UPGRADE_COPY = {
  quotes: 'Quotes require Growth or higher. Manage your plan on knockscout.com.',
  forms: 'Forms require Growth or higher. Manage your plan on knockscout.com.',
  reports: 'Photo reports require Growth or higher. Manage your plan on knockscout.com.',
  teams: 'Teams require a Team or Business subscription. Manage your plan on knockscout.com.',
}

/**
 * Server-side entitlement gate. Returns true if allowed; otherwise writes 403 and returns false.
 */
export async function requirePlanFeature(user, res, featureId) {
  const { planAllows } = await import('./billingPlans.js')
  try {
    const billing = await ensureTrialStarted(user.uid, user.email, {
      accountCreatedAt: user.createdAt || null,
    })
    const effective = resolveEffectivePlan(billing)
    if (planAllows(effective.plan, featureId)) return true
    sendJson(res, 403, {
      error: FEATURE_UPGRADE_COPY[featureId] || 'Upgrade your plan to use this feature.',
      code: 'PLAN_REQUIRED',
      plan: effective.plan,
      feature: featureId,
    })
    return false
  } catch (e) {
    console.warn('requirePlanFeature', e.message)
    // Fail open only when billing store is unavailable so existing paid users aren't locked out.
    return true
  }
}
