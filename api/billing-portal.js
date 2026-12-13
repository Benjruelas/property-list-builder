/**
 * POST /api/billing-portal — Stripe Customer Portal session.
 */
import Stripe from 'stripe'
import { requireAuth } from './_lib/apiAuth.js'
import { getBillingRecord } from './_lib/billingStore.js'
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

  const record = await getBillingRecord(user.uid)
  if (!record?.stripeCustomerId) {
    return sendJson(res, 400, { error: 'No billing customer yet — subscribe to a plan first' })
  }

  try {
    const stripe = new Stripe(stripeKey)
    const session = await stripe.billingPortal.sessions.create({
      customer: record.stripeCustomerId,
      return_url: `${appOrigin}/?billing=portal`,
    })
    return sendJson(res, 200, { url: session.url })
  } catch (e) {
    if (replyIfInvalidJsonBody(res, e)) return
    console.error('billing-portal', e)
    return sendJson(res, 500, { error: e.message || 'Portal failed' })
  }
}
