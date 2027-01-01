import { E2E_TOKEN, isE2EAuthEnabled, readE2EUser } from '../e2eAuth'

/** Bearer token for authenticated KnockScout API routes. */
export async function apiAuthHeaders() {
  if (import.meta.env.DEV) {
    return { Authorization: 'Bearer dev-bypass' }
  }
  if (isE2EAuthEnabled()) {
    return readE2EUser() ? { Authorization: `Bearer ${E2E_TOKEN}` } : {}
  }
  try {
    const { auth } = await import('../config/firebase')
    const token = await auth.currentUser?.getIdToken?.()
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}
