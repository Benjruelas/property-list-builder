/**
 * Short public URLs for client-facing quote, report, and resource share links.
 */

export const DEFAULT_PUBLIC_WEB_ORIGIN = 'https://knockscout.app'

function readViteEnv(name) {
  try {
    return String(import.meta.env?.[name] || '').trim()
  } catch {
    return ''
  }
}

/** True for https origins that a client can open in Safari (not Capacitor / localhost). */
export function isUsablePublicOrigin(origin) {
  try {
    const url = new URL(String(origin || ''))
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    const host = url.hostname.toLowerCase()
    if (!host || host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) return false
    return true
  } catch {
    return false
  }
}

export function getPublicWebOrigin() {
  const envOrigin = readViteEnv('VITE_APP_ORIGIN').replace(/\/$/, '')
  if (isUsablePublicOrigin(envOrigin)) return envOrigin

  const api = readViteEnv('VITE_API_URL')
  if (api) {
    try {
      const apiUrl = new URL(api)
      const derived = `${apiUrl.protocol}//${apiUrl.host}`
      if (isUsablePublicOrigin(derived)) return derived
    } catch {
      /* ignore invalid VITE_API_URL */
    }
  }

  if (typeof window !== 'undefined' && isUsablePublicOrigin(window.location.origin)) {
    return window.location.origin
  }

  return DEFAULT_PUBLIC_WEB_ORIGIN
}

export function normalizePublicOrigin(origin) {
  const candidate = String(origin || '').replace(/\/$/, '')
  if (isUsablePublicOrigin(candidate)) return candidate
  return getPublicWebOrigin()
}

export function encodePublicLinkToken(token) {
  return encodeURIComponent(String(token || '').trim())
}

export function buildQuotePublicUrl(token, origin) {
  const base = normalizePublicOrigin(origin)
  return `${base}/q/${encodePublicLinkToken(token)}`
}

export function buildReportPublicUrl(token, origin) {
  const base = normalizePublicOrigin(origin)
  return `${base}/r/${encodePublicLinkToken(token)}`
}

export function buildResourceSharePublicUrl(token, origin) {
  const base = normalizePublicOrigin(origin)
  return `${base}/s/${encodePublicLinkToken(token)}`
}

export function parseQuoteTokenFromPublicUrl(url) {
  const match = String(url || '').match(/\/q\/([^/?#]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}

export function parseReportTokenFromPublicUrl(url) {
  const match = String(url || '').match(/\/r\/([^/?#]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}

export function parseShareTokenFromPublicUrl(url) {
  const match = String(url || '').match(/\/s\/([^/?#]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}

/**
 * Public-only SPA routes (no main App). Note: `?share=` is intentionally NOT
 * a public route — the main app loads and runs the authenticated claim flow.
 */
export function parsePublicRoute(pathname = '', search = '') {
  const path = String(pathname || '')
  if (/^\/reset-password\/?$/.test(path)) {
    return { type: 'reset-password' }
  }
  if (/^\/auth\/google-handoff\/?$/.test(path)) {
    return { type: 'google-handoff' }
  }
  if (/^\/terms\/?$/.test(path)) {
    return { type: 'terms' }
  }
  if (/^\/privacy\/?$/.test(path)) {
    return { type: 'privacy' }
  }
  const quoteMatch = path.match(/^\/q\/([^/?#]+)\/?$/)
  if (quoteMatch) {
    return { type: 'quote', token: decodeURIComponent(quoteMatch[1]) }
  }
  const reportMatch = path.match(/^\/r\/([^/?#]+)\/?$/)
  if (reportMatch) {
    return { type: 'report', token: decodeURIComponent(reportMatch[1]) }
  }
  // /s/{token} is served by the share-landing API (OG + redirect). If the SPA
  // ever loads it, treat as a share claim hint via query after redirect.
  const shareMatch = path.match(/^\/s\/([^/?#]+)\/?$/)
  if (shareMatch) {
    return { type: 'share-redirect', token: decodeURIComponent(shareMatch[1]) }
  }

  const params = new URLSearchParams(search || '')
  const quote = params.get('quote')
  if (quote) return { type: 'quote', token: quote }
  const report = params.get('report')
  if (report) return { type: 'report', token: report }
  const form = params.get('form')
  if (form) return { type: 'form', token: form }
  return null
}

/** Read pending share claim token from `?share=` (main app, not a public route). */
export function getShareClaimTokenFromWindow() {
  if (typeof window === 'undefined') return ''
  try {
    const params = new URLSearchParams(window.location.search || '')
    return String(params.get('share') || '').trim()
  } catch {
    return ''
  }
}

export function getPublicRouteFromWindow() {
  if (typeof window === 'undefined') return null
  return parsePublicRoute(window.location.pathname, window.location.search)
}
