/**
 * Local-only dev bypass tokens → synthetic users (must stay aligned with src/utils/devPersona.js).
 *
 * The bypass is never decided from request headers. Origin and Host are client-controlled,
 * so a preview deploy must not accept `dev-bypass` just because the caller sends
 * `Origin: http://localhost`.
 */

export const DEV_BYPASS_USER_A = { uid: 'dev-local', email: 'dev@localhost' }
export const DEV_BYPASS_USER_B = { uid: 'dev-local-2', email: 'dev2@localhost' }

const TOKEN_TO_USER = {
  'dev-bypass': DEV_BYPASS_USER_A,
  'dev-bypass-2': DEV_BYPASS_USER_B,
}

function envFlagOn(name) {
  const value = process.env[name]
  return value === '1' || value === 'true'
}

/** Explicit opt-in. Either name is accepted so existing local .env files keep working. */
export function isDevBypassFlagEnabled() {
  return envFlagOn('DEV_BYPASS') || envFlagOn('ENABLE_DEV_BYPASS')
}

/**
 * Local process only: NODE_ENV=development, or no Vercel environment at all.
 * Deployed production and preview always refuse, even if the flag is set.
 */
export function isDevBypassEnvironment() {
  const vercelEnv = process.env.VERCEL_ENV || ''
  if (vercelEnv === 'production' || vercelEnv === 'preview') return false
  if (process.env.NODE_ENV === 'production') return false
  if (process.env.NODE_ENV === 'development') return true
  return !vercelEnv
}

/**
 * Whether synthetic dev-bypass tokens may be used.
 * Requires a server-side flag (DEV_BYPASS=1 or ENABLE_DEV_BYPASS=true) and a
 * local environment. The request argument is ignored; headers are not consulted.
 */
export function isDevBypassAllowed(_req) {
  return isDevBypassFlagEnabled() && isDevBypassEnvironment()
}

/** @returns {{ uid: string, email: string } | null} */
export function resolveDevBypassUser(idToken) {
  if (!idToken || typeof idToken !== 'string') return null
  return TOKEN_TO_USER[idToken] || null
}

export function isDevBypassToken(idToken) {
  return !!(idToken && TOKEN_TO_USER[idToken])
}

/** Both synthetic emails (for share validation in dev). */
export const DEV_BYPASS_KNOWN_EMAILS = [
  DEV_BYPASS_USER_A.email,
  DEV_BYPASS_USER_B.email,
]
