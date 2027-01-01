import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'
import Stripe from 'stripe'
import { markQuotePaidFromStripe } from './public-quote.js'
import { claimStripeEvent } from './_lib/idempotency.js'
import { normalizePlanId } from './_lib/billingPlans.js'
import {
  applySubscriptionToUser,
  clearSubscriptionKeepTrial,
  uidForStripeCustomer,
} from './_lib/billingStore.js'

export const config = {
  api: { bodyParser: false },
}

const stripeKey = process.env.STRIPE_SECRET_KEY
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET

async function readRawBody(req) {
  if (typeof req.body === 'string') return req.body
  if (Buffer.isBuffer(req.body)) return req.body
  const chunks = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return Buffer.concat(chunks)
}

function planFromSubscription(sub) {
  const metaPlan = sub?.metadata?.plan
  if (metaPlan) return normalizePlanId(metaPlan)
  const price = sub?.items?.data?.[0]?.price
  const fromPrice = price?.metadata?.plan
  if (fromPrice) return normalizePlanId(fromPrice)
  return 'starter'
}

async function resolveUid(stripe, sessionOrSub) {
  const metaUid = sessionOrSub?.metadata?.firebaseUid || sessionOrSub?.client_reference_id
  if (metaUid) return metaUid
  const customerId = typeof sessionOrSub?.customer === 'string'
    ? sessionOrSub.customer
    : sessionOrSub?.customer?.id
  if (customerId) {
    const mapped = await uidForStripeCustomer(customerId)
    if (mapped) return mapped
    try {
      const customer = await stripe.customers.retrieve(customerId)
      if (customer?.metadata?.firebaseUid) return customer.metadata.firebaseUid
    } catch {
      /* ignore */
    }
  }
  return null
}

async function syncSubscription(stripe, sub) {
  const uid = await resolveUid(stripe, sub)
  if (!uid) {
    console.warn('stripe webhook: no firebase uid for subscription', sub?.id)
    return
  }
  const status = sub.status
  if (status === 'canceled' || status === 'unpaid' || status === 'incomplete_expired') {
    await clearSubscriptionKeepTrial(uid)
    return
  }
  const item = sub.items?.data?.[0]
  await applySubscriptionToUser(uid, {
    plan: planFromSubscription(sub),
    status,
    seatQuantity: item?.quantity || 1,
    stripeCustomerId: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id,
    stripeSubscriptionId: sub.id,
    currentPeriodEnd: sub.current_period_end
      ? new Date(sub.current_period_end * 1000).toISOString()
      : null,
  })
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' })
  }

  if (!stripeKey || !webhookSecret) {
    return sendJson(res, 503, { error: 'Stripe webhook not configured' })
  }

  const stripe = new Stripe(stripeKey)
  const sig = req.headers['stripe-signature']

  let event
  try {
    const rawBody = await readRawBody(req)
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret)
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('Stripe webhook signature error', err.message)
    return sendJson(res, 400, { error: `Webhook Error: ${err.message}` })
  }

  try {
    if (!(await claimStripeEvent(event.id))) {
      return sendJson(res, 200, { received: true, duplicate: true })
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object
      if (session.mode === 'subscription' || session.metadata?.kind === 'saas_subscription') {
        if (session.subscription) {
          const sub = await stripe.subscriptions.retrieve(session.subscription)
          if (!sub.metadata?.firebaseUid && session.metadata?.firebaseUid) {
            await stripe.subscriptions.update(sub.id, {
              metadata: {
                ...sub.metadata,
                firebaseUid: session.metadata.firebaseUid,
                plan: session.metadata.plan || sub.metadata?.plan || '',
              },
            })
          }
          await syncSubscription(stripe, {
            ...sub,
            metadata: {
              ...sub.metadata,
              firebaseUid: session.metadata?.firebaseUid || sub.metadata?.firebaseUid,
              plan: session.metadata?.plan || sub.metadata?.plan,
            },
            client_reference_id: session.client_reference_id,
          })
        }
      } else if (session.payment_status === 'paid') {
        await markQuotePaidFromStripe(session.metadata || {}, session.payment_intent)
      }
    }

    if (
      event.type === 'customer.subscription.created'
      || event.type === 'customer.subscription.updated'
      || event.type === 'customer.subscription.deleted'
    ) {
      await syncSubscription(stripe, event.data.object)
    }

    if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
      const invoice = event.data.object
      if (invoice.subscription) {
        const sub = await stripe.subscriptions.retrieve(invoice.subscription)
        await syncSubscription(stripe, sub)
      }
    }

    return sendJson(res, 200, { received: true })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('stripe-webhook handler error', err)
    return sendJson(res, 500, { error: 'Webhook handler failed' })
  }
}
