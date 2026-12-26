# Stripe Billing setup (KnockScout subscriptions)

## Without an EIN (do this first)

You can activate Stripe as a **US individual / sole proprietor** using your **SSN** — no LLC or EIN required to take test or live payments.

1. Open [Stripe Dashboard](https://dashboard.stripe.com) → complete **Business settings**.
2. Business type: **Individual / Sole proprietor**.
3. Tax ID: enter your **SSN** (not EIN).
4. Add support email/phone, statement descriptor `KNOCKSCOUT`, and a bank account for payouts.
5. Enable **Payments**, **Billing**, and **Link** (Payment methods).
6. Stay in **Test mode** until the integration is verified (see below).

Live identity verification is a one-time Dashboard flow; the app can be built entirely against **test keys** first.

## Test mode (no real money)

1. Toggle **Test mode** on in the Dashboard.
2. Copy `pk_test_…` and `sk_test_…` into Vercel / `.env`:
   - `STRIPE_SECRET_KEY`
   - `VITE_STRIPE_PUBLISHABLE_KEY`
3. Create the catalog (products, prices, payment links):

```bash
STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-setup-billing-catalog.js
```

4. Paste printed Price IDs and Payment Link URLs into Vercel env (see `.env.example`).
5. Webhooks locally:

```bash
stripe listen --forward-to localhost:3000/api/stripe-webhook
```

Use the CLI `whsec_…` as `STRIPE_WEBHOOK_SECRET` for local dev.

6. Pay with card `4242 4242 4242 4242` (any future expiry / CVC).

## Catalog the script creates

| Plan | Monthly | Annual | Seats |
|------|---------|--------|-------|
| Starter | $20 | $200/yr | 1 |
| Growth | $45 | $450/yr | 1 |
| Team | $79 / seat | $790 / seat / yr | quantity |
| Business | $129 / seat | $1,290 / seat / yr | quantity |

Price metadata: `plan`, `billing` (`monthly`|`annual`).

## Customer Portal

Dashboard → Settings → Billing → Customer portal:

- Allow cancel, update payment method, switch plans among KnockScout prices.
- Success / return URLs: `https://app.knockscout.app/settings` (or your APP_ORIGIN).

## Going live

1. Finish sole-prop verification + bank.
2. Re-run the catalog script with `sk_live_…` (live catalog is separate from test).
3. Point production webhook to `https://app.knockscout.app/api/stripe-webhook` for:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.paid`
   - `invoice.payment_failed`
4. Swap Vercel Production env to live keys and Price / Payment Link IDs.

## After LLC + EIN

See [stripe-llc-migration.md](./stripe-llc-migration.md).
