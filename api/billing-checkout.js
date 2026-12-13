/**
 * POST /api/billing-checkout { plan, billing?: 'monthly'|'annual', seats?: number }
 * Creates a Stripe Checkout Session for a subscription.
 */
import Stripe from 'stripe'
import { requireAuth } from './_lib/apiAuth.js'
import { resolvePriceId, normalizePlanId } from './_lib/billingPlans.js'
import { ensureTrialStarted, getBillingRecord, saveBillingRecord } from './_lib/billingStore.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

const stripeKey = process.env.STRIPE_SECRET_KEY
const appOrigin = (process.env.APP_ORIGIN || 'https://app.knockscout.app').replace(/\/$/, '')

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })

  if (!stripeKey) {
    return sendJson(res, 503, { error: 'Stripe is not configured' })
  }

  const user = await requireAuth(req, res)
  if (!user) return

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
  const plan = normalizePlanId(body.plan)
  const billing = body.billing === 'annual' ? 'annual' : 'monthly'
  const seats = Math.max(1, Math.min(100, Number(body.seats) || 1))
  const priceId = resolvePriceId(plan, billing)
  if (!priceId) {
    return sendJson(res, 400, {
      error: `Price not configured for ${plan}/${billing}. Run scripts/stripe-setup-billing-catalog.js`,
    })
  }

  const stripe = new Stripe(stripeKey)
  await ensureTrialStarted(user.uid, user.email, {
    accountCreatedAt: user.createdAt || null,
  })
  let record = await getBillingRecord(user.uid)

  try {
    let customerId = record?.stripeCustomerId || null
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email || undefined,
        metadata: { firebaseUid: user.uid },
      })
      customerId = customer.id
      record = {
        ...(record || {}),
        uid: user.uid,
        email: user.email || null,
        stripeCustomerId: customerId,
      }
      await saveBillingRecord(user.uid, record)
    }

    const perSeat = plan === 'team' || plan === 'business'
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      client_reference_id: user.uid,
      line_items: [{ price: priceId, quantity: perSeat ? seats : 1 }],
      success_url: `${appOrigin}/?billing=success&plan=${plan}`,
      cancel_url: `${appOrigin}/?billing=cancel`,
      allow_promotion_codes: true,
      subscription_data: {
        metadata: {
          firebaseUid: user.uid,
          plan,
          billing,
        },
      },
      metadata: {
        firebaseUid: user.uid,
        plan,
        billing,
        kind: 'saas_subscription',
      },
    })

    return sendJson(res, 200, { url: session.url, sessionId: session.id })
  } catch (e) {
    if (replyIfInvalidJsonBody(res, e)) return
    console.error('billing-checkout', e)
    return sendJson(res, 500, { error: e.message || 'Checkout failed' })
  }
}
