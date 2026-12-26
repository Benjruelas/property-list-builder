/**
 * Cold-start readiness for the boot splash.
 * Keep the logo cover up until the signed-in shell can fade in fully painted —
 * not black map → tiles → leads.
 *
 * @param {{
 *   authLoading?: boolean,
 *   basemapStatus?: string,
 *   mapReady?: boolean,
 *   currentUser?: unknown,
 *   leadsBootSettled?: boolean,
 *   leadsLoading?: boolean,
 * }} opts
 */
export function isBootAppReady(opts = {}) {
  const authLoading = Boolean(opts.authLoading)
  const basemapStatus = String(opts.basemapStatus || '')
  const mapReady = Boolean(opts.mapReady)
  const signedIn = Boolean(opts.currentUser)
  const leadsBootSettled = opts.leadsBootSettled
  const leadsLoading = Boolean(opts.leadsLoading)

  if (authLoading) return false

  const basemapSettled = basemapStatus === 'ready' || basemapStatus === 'error'
  if (!basemapSettled) return false

  // MapGL only mounts once the style is ready — wait for onLoad so tiles exist.
  if (basemapStatus === 'ready' && !mapReady) return false

  // Signed-in: wait for the first leads pass (cached or network).
  if (signedIn) {
    if (leadsBootSettled === false) return false
    if (leadsLoading) return false
  }

  return true
}
