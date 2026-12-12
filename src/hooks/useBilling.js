import { useCallback, useEffect, useState } from 'react'
import { fetchBilling } from '@/utils/billing'

const DEFAULT_ENTITLEMENTS = {
  quotes: false,
  forms: false,
  reports: false,
  teams: false,
}

/**
 * Load SaaS plan + entitlements for the signed-in user (starts Growth trial server-side).
 */
export function useBilling(getToken, currentUser) {
  const [billing, setBilling] = useState(null)
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    if (!getToken || !currentUser?.uid) {
      setBilling(null)
      return null
    }
    setLoading(true)
    try {
      const data = await fetchBilling(getToken)
      setBilling(data.billing)
      return data.billing
    } catch {
      setBilling(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [getToken, currentUser?.uid])

  useEffect(() => {
    refresh()
  }, [refresh])

  const entitlements = billing?.entitlements || DEFAULT_ENTITLEMENTS

  return {
    billing,
    loading,
    refresh,
    entitlements,
    canAccessQuotes: !!entitlements.quotes,
    canAccessForms: !!entitlements.forms,
    canAccessReports: !!entitlements.reports,
    canAccessTeams: !!entitlements.teams,
  }
}
