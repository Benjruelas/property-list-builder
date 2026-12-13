/**
 * GET /api/billing — current plan, trial, entitlements (starts trial on first visit).
 */
import { requireAuth } from './_lib/apiAuth.js'
import { ensureTrialStarted, publicBillingView } from './_lib/billingStore.js'
import { PLAN_LABELS, PLAN_FEATURES } from './_lib/billingPlans.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })

  const user = await requireAuth(req, res)
  if (!user) return

  try {
    const record = await ensureTrialStarted(user.uid, user.email, {
      accountCreatedAt: user.createdAt || null,
    })
    return sendJson(res, 200, {
      billing: publicBillingView(record),
      plans: PLAN_LABELS,
      features: PLAN_FEATURES,
    })
  } catch (e) {
    if (replyIfInvalidJsonBody(res, e)) return
    console.error('billing GET', e)
    return sendJson(res, 500, { error: e.message || 'Billing lookup failed' })
  }
}
