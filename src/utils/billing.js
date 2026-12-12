import { Capacitor } from '@capacitor/core'
import { resolveApiUrl } from './apiBase'

export const PLAN_LABELS = {
  starter: 'Starter',
  growth: 'Growth',
  team: 'Team',
  business: 'Business',
}

export const BILLING_PRICING_URL = 'https://knockscout.com/#pricing'

export async function fetchBilling(getToken) {
  const token = typeof getToken === 'function' ? await getToken() : getToken
  const res = await fetch(resolveApiUrl('/api/billing'), {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Could not load billing')
  }
  return res.json()
}

/** Open an external billing URL (Safari / Chrome), not inside the app WebView. */
export async function openExternalBillingUrl(url) {
  if (!url) throw new Error('Missing billing URL')
  if (Capacitor.isNativePlatform()) {
    const { Browser } = await import('@capacitor/browser')
    await Browser.open({ url })
    return
  }
  const opened = window.open(url, '_blank', 'noopener,noreferrer')
  if (!opened) window.location.assign(url)
}

/**
 * Subscribers → Stripe Customer Portal.
 * Everyone else → public pricing page (or explicit fallbackUrl).
 */
export async function openBillingManageUrl(getToken, { fallbackUrl = BILLING_PRICING_URL } = {}) {
  if (!getToken) {
    await openExternalBillingUrl(fallbackUrl)
    return { url: fallbackUrl }
  }
  const token = typeof getToken === 'function' ? await getToken() : getToken
  const res = await fetch(resolveApiUrl('/api/billing-portal'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (fallbackUrl) {
      await openExternalBillingUrl(fallbackUrl)
      return { url: fallbackUrl, fallback: true }
    }
    throw new Error(data.error || 'Portal failed')
  }
  if (data.url) await openExternalBillingUrl(data.url)
  return data
}

/** @deprecated Prefer openBillingManageUrl — kept for older callers. */
export async function openBillingPortal(getToken) {
  return openBillingManageUrl(getToken)
}

export async function startBillingCheckout(getToken, { plan, billing = 'monthly', seats = 1 }) {
  const token = typeof getToken === 'function' ? await getToken() : getToken
  const res = await fetch(resolveApiUrl('/api/billing-checkout'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ plan, billing, seats }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Checkout failed')
  if (data.url) await openExternalBillingUrl(data.url)
  return data
}

/** Shown in Settings → Team when the signed-in plan cannot use teams. */
export function teamsPlanUpgradeMessage({ billing, canAccessTeams, hasTeamMembership } = {}) {
  if (!billing || canAccessTeams || hasTeamMembership) return ''
  return 'Teams need the Team plan.'
}

export function trialRemainingLabel(trialEndsAt) {
  if (!trialEndsAt) return null
  const end = Date.parse(trialEndsAt)
  if (!Number.isFinite(end)) return null
  const ms = end - Date.now()
  if (ms <= 0) return 'Trial ended'
  const hours = Math.ceil(ms / (60 * 60 * 1000))
  if (hours < 48) return `${hours}h left on Growth trial`
  const days = Math.ceil(ms / (24 * 60 * 60 * 1000))
  return `${days}d left on Growth trial`
}
