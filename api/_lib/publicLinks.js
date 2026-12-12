/**
 * Short public URLs for client-facing quote and report links.
 * Share links use compact path URLs: /q/{token}, /r/{token}
 */

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
// 22 base62 chars ≈ 131 bits of entropy — brute-force infeasible even without
// per-token throttling (10 chars was only ~59 bits).
const DEFAULT_INVITE_TOKEN_LENGTH = 22

export function generatePublicInviteToken(length = DEFAULT_INVITE_TOKEN_LENGTH) {
  const size = Math.max(8, Math.min(length, 32))
  const bytes = new Uint8Array(size)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < size; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  let out = ''
  for (let i = 0; i < size; i++) out += BASE62[bytes[i] % BASE62.length]
  return out
}

export const DEFAULT_PUBLIC_WEB_ORIGIN = 'https://knockscout.app'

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

export function normalizePublicOrigin(origin) {
  const candidate = String(origin || '').replace(/\/$/, '')
  if (isUsablePublicOrigin(candidate)) return candidate
  return DEFAULT_PUBLIC_WEB_ORIGIN
}

/** Canonical web origin for share/preview links (never Capacitor or localhost). */
export function resolvePublicAppOrigin(req) {
  const configured = String(process.env.APP_ORIGIN || process.env.VITE_APP_ORIGIN || '').replace(/\/$/, '')
  if (isUsablePublicOrigin(configured)) return configured

  const proto = req?.headers?.['x-forwarded-proto'] || 'https'
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '')
    .split(',')[0]
    .trim()
  if (host) {
    const fromHost = `${proto}://${host}`.replace(/\/$/, '')
    if (isUsablePublicOrigin(fromHost)) return fromHost
  }

  const headerOrigin = String(req?.headers?.origin || '').replace(/\/$/, '')
  if (isUsablePublicOrigin(headerOrigin)) return headerOrigin

  return DEFAULT_PUBLIC_WEB_ORIGIN
}

export function encodePublicLinkToken(token) {
  return encodeURIComponent(String(token || '').trim())
}

export function buildQuotePublicUrl(origin, token) {
  return `${normalizePublicOrigin(origin)}/q/${encodePublicLinkToken(token)}`
}

export function buildReportPublicUrl(origin, token) {
  return `${normalizePublicOrigin(origin)}/r/${encodePublicLinkToken(token)}`
}

export function buildResourceSharePublicUrl(origin, token) {
  return `${normalizePublicOrigin(origin)}/s/${encodePublicLinkToken(token)}`
}

export function buildResourceShareClaimPath(token) {
  return `/?share=${encodePublicLinkToken(token)}`
}

export function buildQuotePublicPath(token, { payment } = {}) {
  const params = new URLSearchParams()
  if (payment) params.set('payment', payment)
  const qs = params.toString()
  return `/q/${encodePublicLinkToken(token)}${qs ? `?${qs}` : ''}`
}
