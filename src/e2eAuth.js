/**
 * Local-only auth stub for Playwright. Enabled only when the e2e build sets
 * VITE_E2E=1 and the page is served from localhost. Production builds omit the flag.
 */

export const E2E_SESSION_KEY = 'knockscout_e2e_session'
export const E2E_TOKEN = 'e2e-token'

export function isE2EAuthEnabled() {
  if (import.meta.env.VITE_E2E !== '1') return false
  if (typeof window === 'undefined') return false
  const host = String(window.location.hostname || '')
  return host === 'localhost' || host === '127.0.0.1'
}

export function readE2EUser() {
  try {
    const raw = localStorage.getItem(E2E_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.uid) return null
    return {
      uid: String(parsed.uid),
      email: String(parsed.email || ''),
      displayName: String(parsed.displayName || parsed.email || 'E2E User'),
    }
  } catch {
    return null
  }
}

export function writeE2EUser(user) {
  localStorage.setItem(E2E_SESSION_KEY, JSON.stringify(user))
}

export function clearE2EUser() {
  localStorage.removeItem(E2E_SESSION_KEY)
}

export function e2eUserFromEmail(email) {
  const normalized = String(email || '').trim().toLowerCase()
  const restricted = normalized.includes('restricted')
  return {
    uid: restricted ? 'e2e-restricted' : 'e2e-owner',
    email: normalized || (restricted ? 'restricted@example.com' : 'owner@example.com'),
    displayName: restricted ? 'Restricted Member' : 'Team Owner',
  }
}
