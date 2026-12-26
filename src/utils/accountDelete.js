import { getApiBaseUrl } from './apiBase'

/**
 * Wipe server account data + Firebase Auth user.
 * Requires { confirm: 'DELETE' }.
 */
export async function deleteAccount(getToken, { confirm = 'DELETE' } = {}) {
  const token = typeof getToken === 'function' ? await getToken() : null
  if (!token) throw new Error('Sign in required')

  const response = await fetch(`${getApiBaseUrl()}/account-delete`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ confirm }),
  })

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`)
  }
  return data
}

/** Clear local caches after a successful account deletion. */
export function clearLocalAccountCaches() {
  try {
    const keys = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key) keys.push(key)
    }
    for (const key of keys) {
      try { localStorage.removeItem(key) } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  try {
    sessionStorage.clear()
  } catch { /* ignore */ }
}
