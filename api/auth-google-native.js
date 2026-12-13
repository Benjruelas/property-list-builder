/**
 * Native Capacitor Google Sign-In → Firebase session tokens.
 *
 * POST { idToken } → { customToken, idToken, refreshToken, expiresIn, localId, ... }
 *
 * The iOS/Android Google Sign-In SDK returns a Google ID token. We verify it,
 * mint a Firebase custom token, then exchange that server-side for ID/refresh
 * tokens so the Capacitor WebView never has to call Identity Toolkit itself
 * (signInWithCustomToken hangs in WKWebView).
 */

import { applyCors } from './_lib/cors.js'
import { rateLimit, clientIp } from './_lib/rateLimit.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'
import {
  exchangeCustomTokenForSession,
  mintFirebaseCustomTokenForGoogleProfile,
  resolveGoogleOAuthWebClientId,
  verifyGoogleIdTokenClaims,
} from './_lib/googleHandoff.js'

function allowedGoogleAudiences(webClientId) {
  const list = [webClientId]
  const ios = (
    process.env.GOOGLE_IOS_CLIENT_ID
    || process.env.VITE_GOOGLE_IOS_CLIENT_ID
    // Public iOS OAuth client for com.knockscout.app (same Google Cloud project)
    || '495820121012-u3fo5j92q4rm1j4shccuri6omm1squlf.apps.googleusercontent.com'
  ).trim()
  if (ios) list.push(ios)
  return [...new Set(list.filter(Boolean))]
}

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'POST, OPTIONS' })

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS')
    return sendJson(res, 405, { error: 'Method not allowed' })
  }

  const ip = clientIp(req)
  const rl = await rateLimit({ key: `google-native:${ip}`, limit: 40, windowSec: 3600 })
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfter || 60))
    return sendJson(res, 429, { error: 'Too many sign-in attempts. Try again later.' })
  }

  const idToken = String(req.body?.idToken || '').trim()
  if (!idToken) {
    return sendJson(res, 400, { error: 'idToken is required.' })
  }

  try {
    const webClientId = await resolveGoogleOAuthWebClientId()
    if (!webClientId) {
      return sendJson(res, 503, {
        error: 'Google sign-in is not configured. Set GOOGLE_OAUTH_WEB_CLIENT_ID.',
      })
    }

    const audiences = allowedGoogleAudiences(webClientId)
    let profile = null
    let lastErr = null
    for (const audience of audiences) {
      try {
        profile = await verifyGoogleIdTokenClaims(idToken, audience)
        break
      } catch (err) {
        lastErr = err
      }
    }
    if (!profile?.sub) {
      console.warn('[auth-google-native] id token verify failed', lastErr?.message || lastErr)
      return sendJson(res, 401, { error: 'Invalid Google sign-in token.' })
    }

    const { uid, customToken } = await mintFirebaseCustomTokenForGoogleProfile(profile)
    const session = await exchangeCustomTokenForSession(customToken)
    return sendJson(res, 200, {
      ok: true,
      uid,
      customToken,
      idToken: session.idToken,
      refreshToken: session.refreshToken,
      expiresIn: session.expiresIn,
      localId: session.localId || uid,
      email: session.email || profile.email || null,
      displayName: session.displayName || profile.name || null,
      photoUrl: session.photoUrl || profile.picture || null,
      emailVerified: session.emailVerified || Boolean(profile.emailVerified),
      googleSub: profile.sub,
    })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('[auth-google-native]', err?.code || '', err?.message || err)
    return sendJson(res, 500, { error: 'Unable to finish Google sign-in. Try again.' })
  }
}
