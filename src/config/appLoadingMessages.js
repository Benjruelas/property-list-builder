/** Boot splash taglines — map app, public quote/report/form links. */
import { parsePublicRoute } from '../utils/publicLinks'

export const APP_LOADING_MESSAGES = {
  mapAuth: 'Loading KnockScout…',
  mapBasemap: 'Loading your map…',
  mapLeads: 'Loading your leads…',
  mapReady: 'Almost ready…',
  quote: 'Loading quote…',
  report: 'Loading report…',
  form: 'Loading form…',
}

/** Route kind inferred from /q/, /r/, or legacy ?quote= / ?report= / ?form= params. */
export function getAppLoadingRoute(
  search = typeof window !== 'undefined' ? window.location.search : '',
  pathname = typeof window !== 'undefined' ? window.location.pathname : '',
) {
  const parsed = parsePublicRoute(pathname, search)
  if (parsed?.type === 'quote') return 'quote'
  if (parsed?.type === 'report') return 'report'
  if (parsed?.type === 'form') return 'form'
  return 'map'
}

/**
 * @param {{
 *   route?: string,
 *   authLoading?: boolean,
 *   basemapLoading?: boolean,
 *   mapWaiting?: boolean,
 *   leadsLoading?: boolean,
 * }} [opts]
 */
export function getAppLoadingMessage(opts = {}) {
  const route = opts.route ?? getAppLoadingRoute()
  if (route === 'quote') return APP_LOADING_MESSAGES.quote
  if (route === 'report') return APP_LOADING_MESSAGES.report
  if (route === 'form') return APP_LOADING_MESSAGES.form
  if (opts.authLoading) return APP_LOADING_MESSAGES.mapAuth
  if (opts.basemapLoading) return APP_LOADING_MESSAGES.mapBasemap
  if (opts.mapWaiting) return APP_LOADING_MESSAGES.mapBasemap
  if (opts.leadsLoading) return APP_LOADING_MESSAGES.mapLeads
  return APP_LOADING_MESSAGES.mapReady
}
