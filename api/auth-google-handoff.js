/**
 * Google OAuth handoff for iOS Home Screen PWAs.
 *
 * POST { action: 'start' } → { handoffId, pollToken, authUrl }
 * POST { action: 'complete', handoffId, idToken } → { ok: true } (legacy bridge)
 * GET  ?handoffId=&pollToken= → { status, customToken? } (token redeemed once)
 *
 * Home Screen opens authUrl (accounts.google.com). Google returns to
 * /api/auth-google-oauth-callback which mints the custom token into KV.
 */

import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'
import { applyCors } from './_lib/cors.js'
import { rateLimit, clientIp } from './_lib/rateLimit.js'
import { getFirebaseAdminAuth } from './_lib/firebaseAdmin.js'
import { verifyFirebaseTokenLocal, verifyFirebaseTokenRest } from './_lib/auth.js'
import {
  HANDOFF_TTL_SEC,
  MAX_AUTH_AGE_SEC,
  createHandoffSecrets,
  createPkcePair,
  buildGooglePkceAuthUrl,
  googleOAuthRedirectUri,
  resolveGoogleOAuthWebClientId,
  resolveGoogleOAuthWebClientSecret,
  handoffKvKey,
  hashPollToken,
  kvDelKey,
  kvGetJson,
  kvSetJsonEx,
  safeEqualHex,
  storageAvailable,
} from './_lib/googleHandoff.js'

async function verifyGoogleIdToken(idToken) {
  const local = await verifyFirebaseTokenLocal(idToken)
  if (local?.uid) {
    // Need auth_time / provider — decode via jose when local verify succeeded.
    try {
      const { createRemoteJWKSet, jwtVerify } = await import('jose')
      const projectId =
        process.env.FIREBASE_PROJECT_ID
        || process.env.VITE_FIREBASE_PROJECT_ID
        || process.env.GCLOUD_PROJECT
        || ''
      const jwks = createRemoteJWKSet(
        new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
      )
      const { payload } = await jwtVerify(idToken, jwks, {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
      })
      return {
        uid: payload.sub,
        email: String(payload.email || '').toLowerCase() || null,
        authTime: Number(payload.auth_time) || 0,
        provider: payload.firebase?.sign_in_provider || '',
      }
    } catch (err) {
      console.warn('[auth-google-handoff] jose claims failed', err?.message || err)
    }
  }

  const rest = await verifyFirebaseTokenRest(idToken)
  if (!rest?.uid) return null
  // REST lookup lacks auth_time; accept but require recent client call + rate limits.
  return {
    uid: rest.uid,
    email: rest.email || null,
    authTime: Math.floor(Date.now() / 1000),
    provider: 'google.com',
  }
}

async function handleStart(req, res) {
  const ip = clientIp(req)
  const rl = await rateLimit({ key: `google-handoff:start:${ip}`, limit: 30, windowSec: 3600 })
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfter || 60))
    return sendJson(res, 429, { error: 'Too many sign-in attempts. Try again later.' })
  }

  if (!storageAvailable()) {
    return sendJson(res, 503, { error: 'Sign-in handoff temporarily unavailable.' })
  }

  const clientId = await resolveGoogleOAuthWebClientId()
  if (!clientId) {
    return sendJson(res, 503, {
      error: 'Google sign-in is not configured. Set GOOGLE_OAUTH_WEB_CLIENT_ID.',
    })
  }
  if (!resolveGoogleOAuthWebClientSecret()) {
    return sendJson(res, 503, {
      error: 'Google sign-in is not configured. Set GOOGLE_OAUTH_WEB_CLIENT_SECRET.',
    })
  }

  const native = Boolean(req.body?.native)
  const secrets = createHandoffSecrets()
  // Prefix native handoffs so the OAuth callback can detect Capacitor even if
  // the KV `native` flag is missing (prevents PWA HTML + custom-scheme Load Failed).
  const handoffId = native ? `n_${secrets.handoffId}` : secrets.handoffId
  const { pollToken, pollTokenHash } = secrets
  const { verifier, challenge } = createPkcePair()
  const redirectUri = googleOAuthRedirectUri()
  const authUrl = buildGooglePkceAuthUrl({
    clientId,
    redirectUri,
    state: handoffId,
    codeChallenge: challenge,
  })

  const ok = await kvSetJsonEx(
    handoffKvKey(handoffId),
    {
      status: 'pending',
      pollTokenHash,
      pkceVerifier: verifier,
      createdAt: Date.now(),
      native,
    },
    HANDOFF_TTL_SEC,
  )
  if (!ok) {
    return sendJson(res, 503, { error: 'Sign-in handoff temporarily unavailable.' })
  }

  return sendJson(res, 200, {
    handoffId,
    pollToken,
    authUrl,
    expiresInSec: HANDOFF_TTL_SEC,
  })
}

async function handleComplete(req, res) {
  const ip = clientIp(req)
  const rl = await rateLimit({ key: `google-handoff:complete:${ip}`, limit: 40, windowSec: 3600 })
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfter || 60))
    return sendJson(res, 429, { error: 'Too many requests. Try again later.' })
  }

  const handoffId = String(req.body?.handoffId || '').trim()
  const idToken = String(req.body?.idToken || '').trim()
  if (!handoffId || !idToken) {
    return sendJson(res, 400, { error: 'handoffId and idToken are required.' })
  }

  if (!storageAvailable()) {
    return sendJson(res, 503, { error: 'Sign-in handoff temporarily unavailable.' })
  }

  const key = handoffKvKey(handoffId)
  const session = await kvGetJson(key)
  if (!session || session.status !== 'pending') {
    return sendJson(res, 410, { error: 'This sign-in session expired. Try again from the Home Screen app.' })
  }

  const verified = await verifyGoogleIdToken(idToken)
  if (!verified?.uid) {
    return sendJson(res, 401, { error: 'Invalid Google sign-in token.' })
  }
  if (verified.provider && verified.provider !== 'google.com') {
    return sendJson(res, 400, { error: 'Google sign-in required.' })
  }
  const nowSec = Math.floor(Date.now() / 1000)
  if (verified.authTime && nowSec - verified.authTime > MAX_AUTH_AGE_SEC) {
    return sendJson(res, 401, { error: 'Google sign-in expired. Try again.' })
  }

  let customToken
  try {
    const adminAuth = await getFirebaseAdminAuth()
    customToken = await adminAuth.createCustomToken(verified.uid)
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('[auth-google-handoff] createCustomToken failed', err?.message || err)
    return sendJson(res, 503, { error: 'Unable to finish Google sign-in. Try again.' })
  }

  const saved = await kvSetJsonEx(
    key,
    {
      status: 'ready',
      pollTokenHash: session.pollTokenHash,
      customToken,
      uid: verified.uid,
      createdAt: session.createdAt,
      completedAt: Date.now(),
    },
    HANDOFF_TTL_SEC,
  )
  if (!saved) {
    return sendJson(res, 503, { error: 'Sign-in handoff temporarily unavailable.' })
  }

  return sendJson(res, 200, { ok: true })
}

async function handleStatus(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
  res.setHeader('Pragma', 'no-cache')
  res.setHeader('Expires', '0')
  res.setHeader('CDN-Cache-Control', 'no-store')
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store')

  const handoffId = String(req.query?.handoffId || '').trim()
  const pollToken = String(req.query?.pollToken || '').trim()
  if (!handoffId || !pollToken) {
    return sendJson(res, 400, { error: 'handoffId and pollToken are required.' })
  }

  if (!storageAvailable()) {
    return sendJson(res, 503, { error: 'Sign-in handoff temporarily unavailable.' })
  }

  const key = handoffKvKey(handoffId)
  const session = await kvGetJson(key)
  if (!session) {
    return sendJson(res, 200, { status: 'expired' })
  }

  if (!safeEqualHex(session.pollTokenHash, hashPollToken(pollToken))) {
    return sendJson(res, 403, { error: 'Invalid poll token.' })
  }

  // Handle status polls for exchanging (in-flight code exchange)
  if (session.status === 'exchanging') {
    return sendJson(res, 200, { status: 'pending' })
  }

  if (session.status === 'pending') {
    return sendJson(res, 200, { status: 'pending' })
  }

  if (session.status === 'failed') {
    const error = String(session.error || 'Google sign-in failed.')
    await kvDelKey(key)
    return sendJson(res, 200, { status: 'failed', error })
  }

  if (session.status === 'ready' && session.customToken) {
    const token = session.customToken
    await kvDelKey(key)
    return sendJson(res, 200, { status: 'ready', customToken: token })
  }

  return sendJson(res, 200, { status: 'expired' })
}

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'GET, POST, OPTIONS' })

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }

  try {
    if (req.method === 'GET') {
      return await handleStatus(req, res)
    }

    if (req.method === 'POST') {
      const action = String(req.body?.action || '').trim()
      if (action === 'start') return await handleStart(req, res)
      if (action === 'complete') return await handleComplete(req, res)
      return sendJson(res, 400, { error: 'Unknown action. Use start or complete.' })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('[auth-google-handoff]', err)
    return sendJson(res, 500, { error: 'Google handoff failed.' })
  }
}
