/** Bearer token for authenticated KnockScout API routes. */
export async function apiAuthHeaders() {
  if (import.meta.env.DEV) {
    return { Authorization: 'Bearer dev-bypass' }
  }
  try {
    const { auth } = await import('../config/firebase')
    const token = await auth.currentUser?.getIdToken?.()
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}
