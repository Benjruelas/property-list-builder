import { resolveApiUrl } from './apiBase'

/**
 * Request a branded password reset email from the KnockScout API.
 *
 * The URL must go through resolveApiUrl. A relative /api path on Capacitor
 * is answered by the local bundle (200 text/html) and never reaches the API.
 */

const RESET_PATH = '/api/auth-password-reset-request'

function passwordResetError(message, code) {
  const err = new Error(message)
  err.code = code
  return err
}

async function readJsonBody(res) {
  const type = String(res.headers?.get?.('content-type') || '').toLowerCase()
  if (!type.includes('application/json')) return null
  try {
    const data = await res.json()
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null
    return data
  } catch {
    return null
  }
}

export async function requestPasswordResetEmail(email) {
  const res = await fetch(resolveApiUrl(RESET_PATH), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: String(email || '').trim() }),
  })

  const data = await readJsonBody(res)
  if (!data) {
    throw passwordResetError(
      'Password reset could not be sent. Try again when the app can reach KnockScout.',
      'auth/internal-error',
    )
  }

  if (res.status === 429) {
    throw passwordResetError(
      data.error || 'Too many requests. Please try again later.',
      'auth/too-many-requests',
    )
  }

  if (res.status === 400) {
    throw passwordResetError(data.error || 'Invalid email address.', 'auth/invalid-email')
  }

  if (!res.ok || data.success !== true) {
    throw passwordResetError(
      data.error || 'Failed to send password reset email.',
      'auth/internal-error',
    )
  }

  return data
}
