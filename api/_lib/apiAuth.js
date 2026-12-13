/**
 * Small helper to require an authenticated user on an API route.
 * Sends a 401 and returns null when authentication fails.
 */
import { authenticate } from './auth.js'
import { sendJson } from './sendJson.js'

export async function requireAuth(req, res) {
  const { user } = await authenticate(req)
  if (!user) {
    sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
    return null
  }
  return user
}

/** Authenticate when a bearer token is present; never 401s for public routes. */
export async function optionalAuth(req) {
  try {
    const { user } = await authenticate(req)
    return user || null
  } catch {
    return null
  }
}

export default requireAuth
