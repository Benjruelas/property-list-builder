#!/usr/bin/env node
/**
 * Create KnockScout subscription Products, Prices, and Payment Links in the
 * Stripe account pointed at by STRIPE_SECRET_KEY (test or live).
 *
 * Usage:
 *   STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-setup-billing-catalog.js
 *
 * Prints env lines to paste into Vercel / .env and landing .env.
 */

import Stripe from 'stripe'

const key = process.env.STRIPE_SECRET_KEY
if (!key) {
  console.error('Set STRIPE_SECRET_KEY (sk_test_… or sk_live_…)')
  process.exit(1)
}

const stripe = new Stripe(key)
const appOrigin = (process.env.APP_ORIGIN || 'https://app.knockscout.app').replace(/\/$/, '')
const landOrigin = (process.env.LANDING_ORIGIN || 'https://knockscout.app').replace(/\/$/, '')

const PLANS = [
  {
    id: 'starter',
    name: 'KnockScout Starter',
    description: 'Field CRM: map, leads, deals, photos, lists, paths, outreach. No Quotes, Forms, or Teams.',
    monthly: 2000,
    annual: 20000,
    perSeat: false,
  },
  {
    id: 'growth',
    name: 'KnockScout Growth',
    description: 'Everything in Starter plus Quotes, Forms, and Photo reports.',
    monthly: 4500,
    annual: 45000,
    perSeat: false,
  },
  {
    id: 'team',
    name: 'KnockScout Team',
    description: 'Growth plus Teams collaboration. Priced per seat.',
    monthly: 7900,
    annual: 79000,
    perSeat: true,
  },
  {
    id: 'business',
    name: 'KnockScout Business',
    description: 'Team plus higher storage and seats. Priced per seat.',
    monthly: 12900,
    annual: 129000,
    perSeat: true,
  },
]

async function findOrCreateProduct(plan) {
  const existing = await stripe.products.search({
    query: `metadata['knockscout_plan']:'${plan.id}' AND active:'true'`,
    limit: 1,
  }).catch(() => null)

  if (existing?.data?.[0]) return existing.data[0]

  return stripe.products.create({
    name: plan.name,
    description: plan.description,
    metadata: { knockscout_plan: plan.id },
  })
}

async function findOrCreatePrice(productId, plan, interval) {
  const unitAmount = interval === 'year' ? plan.annual : plan.monthly
  const billing = interval === 'year' ? 'annual' : 'monthly'
  const list = await stripe.prices.list({ product: productId, active: true, limit: 100 })
  const match = list.data.find((p) => (
    p.recurring?.interval === interval
    && p.unit_amount === unitAmount
    && p.metadata?.plan === plan.id
    && p.metadata?.billing === billing
  ))
  if (match) return match

  return stripe.prices.create({
    product: productId,
    currency: 'usd',
    unit_amount: unitAmount,
    recurring: {
      interval,
      ...(plan.perSeat ? {} : {}),
    },
    metadata: {
      plan: plan.id,
      billing,
      per_seat: plan.perSeat ? 'true' : 'false',
    },
  })
}

async function findOrCreatePaymentLink(priceId, plan, billing) {
  const links = await stripe.paymentLinks.list({ active: true, limit: 100 })
  const match = links.data.find((l) => (
    l.metadata?.plan === plan.id
    && l.metadata?.billing === billing
  ))
  if (match) return match

  return stripe.paymentLinks.create({
    line_items: [{ price: priceId, quantity: 1 }],
    after_completion: {
      type: 'redirect',
      redirect: { url: `${appOrigin}/?billing=success&plan=${plan.id}` },
    },
    subscription_data: {
      metadata: { plan: plan.id, billing },
    },
    metadata: { plan: plan.id, billing },
    allow_promotion_codes: true,
  })
}

async function main() {
  const mode = key.startsWith('sk_live') ? 'live' : 'test'
  console.log(`\nKnockScout billing catalog (${mode})\n`)

  const env = {}

  for (const plan of PLANS) {
    const product = await findOrCreateProduct(plan)
    console.log(`Product ${plan.id}: ${product.id}`)

    const monthly = await findOrCreatePrice(product.id, plan, 'month')
    const annual = await findOrCreatePrice(product.id, plan, 'year')
    const keyBase = plan.id.toUpperCase()
    env[`STRIPE_PRICE_${keyBase}_MONTHLY`] = monthly.id
    env[`STRIPE_PRICE_${keyBase}_ANNUAL`] = annual.id

    const linkMonthly = await findOrCreatePaymentLink(monthly.id, plan, 'monthly')
    const linkAnnual = await findOrCreatePaymentLink(annual.id, plan, 'annual')
    env[`VITE_STRIPE_LINK_${keyBase}_MONTHLY`] = linkMonthly.url
    env[`VITE_STRIPE_LINK_${keyBase}_ANNUAL`] = linkAnnual.url

    console.log(`  monthly ${monthly.id} → ${linkMonthly.url}`)
    console.log(`  annual  ${annual.id} → ${linkAnnual.url}`)
  }

  console.log('\n# --- paste into property_list_builder / Vercel ---')
  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith('STRIPE_PRICE_')) console.log(`${k}=${v}`)
  }
  console.log('\n# --- paste into knockscout-landing .env (or Vercel) ---')
  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith('VITE_STRIPE_LINK_')) console.log(`${k}=${v}`)
  }
  console.log(`\nPortal return hint: ${appOrigin}`)
  console.log(`Landing: ${landOrigin}/#pricing\n`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
