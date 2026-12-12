import { useCallback, useEffect, useState } from 'react'
import { CreditCard, ExternalLink } from 'lucide-react'
import { Button } from '../ui/button'
import { showToast } from '../ui/toast'
import {
  PLAN_LABELS,
  fetchBilling,
  openBillingManageUrl,
  trialRemainingLabel,
} from '@/utils/billing'

const PRICING_URL = 'https://knockscout.com/#pricing'

function Section({ icon: Icon, title, children, defaultOpen = true, panelOpen }) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => {
    if (panelOpen) setOpen(defaultOpen)
  }, [panelOpen, defaultOpen])
  return (
    <div className="settings-section border border-white/10 rounded-lg overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold hover:bg-white/5 transition-colors"
      >
        <Icon className="h-4 w-4 flex-shrink-0 opacity-70" />
        <span className="flex-1 text-left">{title}</span>
        <span className="text-xs opacity-50">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && <div className="px-4 pb-4 space-y-3">{children}</div>}
    </div>
  )
}

export function BillingSettingsSection({ getToken, panelOpen, onBillingChange }) {
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [billing, setBilling] = useState(null)

  const reload = useCallback(async () => {
    if (!getToken) return
    setLoading(true)
    try {
      const data = await fetchBilling(getToken)
      setBilling(data.billing)
      onBillingChange?.(data.billing)
    } catch (e) {
      showToast(e.message || 'Could not load plan', 'error')
    } finally {
      setLoading(false)
    }
  }, [getToken, onBillingChange])

  useEffect(() => {
    if (panelOpen) reload()
  }, [panelOpen, reload])

  const handleManageOnWebsite = async () => {
    setBusy(true)
    try {
      await openBillingManageUrl(billing?.hasSubscription ? getToken : null, {
        fallbackUrl: PRICING_URL,
      })
    } catch (e) {
      showToast(e.message || 'Could not open billing website', 'error')
    } finally {
      setBusy(false)
    }
  }

  const trialLabel = trialRemainingLabel(billing?.trialEndsAt)
  const planName = PLAN_LABELS[billing?.plan] || 'Starter'
  const manageLabel = billing?.hasSubscription
    ? 'Manage plan on website'
    : 'View plans on website'

  return (
    <Section panelOpen={panelOpen} icon={CreditCard} title="Plan & billing" defaultOpen>
      {loading ? (
        <p className="text-sm opacity-60">Loading plan…</p>
      ) : (
        <>
          <div className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5">
            <p className="text-sm font-semibold">
              {planName}
              {billing?.source === 'trial' ? ' (trial)' : ''}
              {billing?.source === 'grandfathered' || billing?.grandfathered
                ? ' (legacy)'
                : ''}
            </p>
            {trialLabel && billing?.source === 'trial' && (
              <p className="text-xs opacity-70 mt-0.5">{trialLabel}</p>
            )}
            {(billing?.source === 'grandfathered' || billing?.grandfathered) && (
              <p className="text-xs opacity-70 mt-0.5">
                Grandfathered Business access for early accounts.
              </p>
            )}
            {billing?.source === 'stripe' && billing?.status && (
              <p className="text-xs opacity-60 mt-0.5 capitalize">
                Status: {String(billing.status).replace(/_/g, ' ')}
              </p>
            )}
            {billing?.source === 'stripe' && billing?.currentPeriodEnd && (
              <p className="text-xs opacity-60 mt-0.5">
                Renews {new Date(billing.currentPeriodEnd).toLocaleDateString()}
              </p>
            )}
            {billing?.source === 'stripe' && billing?.seatQuantity > 1 && (
              <p className="text-xs opacity-60 mt-0.5">
                Seats: {billing.seatQuantity}
              </p>
            )}
            <ul className="mt-2 text-xs opacity-70 space-y-0.5">
              <li>Quotes / Forms / Reports: {billing?.entitlements?.quotes ? 'Yes' : 'No'}</li>
              <li>Teams: {billing?.entitlements?.teams ? 'Yes' : 'No'}</li>
            </ul>
          </div>

          <p className="text-xs opacity-60 leading-relaxed">
            Plan changes, payment methods, and cancellations are handled on the KnockScout website.
          </p>

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={handleManageOnWebsite}
            className="w-full"
          >
            <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
            {busy ? 'Opening…' : manageLabel}
          </Button>
        </>
      )}
    </Section>
  )
}
