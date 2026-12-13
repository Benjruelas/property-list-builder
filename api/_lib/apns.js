/**
 * Apple Push Notification service (HTTP/2) via signed JWT (.p8 key).
 * Env: APNS_KEY_P8, APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID, APNS_PRODUCTION
 */

import { SignJWT, importPKCS8 } from 'jose'
import { sendJson } from './sendJson.js'

let cachedKey = null
let cachedJwt = null
let cachedJwtExp = 0

function apnsConfigured() {
  return Boolean(
    process.env.APNS_KEY_P8
    && process.env.APNS_KEY_ID
    && process.env.APNS_TEAM_ID
    && (process.env.APNS_BUNDLE_ID || 'com.knockscout.app')
  )
}

function normalizeP8(raw) {
  let key = String(raw || '').trim()
  if (!key) return ''
  // Vercel env often stores newlines as \n
  key = key.replace(/\\n/g, '\n')
  if (!key.includes('BEGIN PRIVATE KEY')) {
    key = `-----BEGIN PRIVATE KEY-----\n${key}\n-----END PRIVATE KEY-----`
  }
  return key
}

async function getSigningKey() {
  if (cachedKey) return cachedKey
  const pem = normalizeP8(process.env.APNS_KEY_P8)
  if (!pem) throw new Error('APNS_KEY_P8 missing')
  cachedKey = await importPKCS8(pem, 'ES256')
  return cachedKey
}

async function getApnsJwt() {
  const now = Math.floor(Date.now() / 1000)
  if (cachedJwt && cachedJwtExp > now + 60) return cachedJwt

  const key = await getSigningKey()
  const kid = process.env.APNS_KEY_ID
  const teamId = process.env.APNS_TEAM_ID
  cachedJwt = await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid })
    .setIssuer(teamId)
    .setIssuedAt(now)
    .sign(key)
  // Apple allows up to 1 hour
  cachedJwtExp = now + 50 * 60
  return cachedJwt
}

function apnsHost() {
  const prod = process.env.APNS_PRODUCTION === '1'
    || process.env.APNS_PRODUCTION === 'true'
  return prod
    ? 'https://api.push.apple.com'
    : 'https://api.sandbox.push.apple.com'
}

/**
 * @param {string} deviceToken
 * @param {{ title: string, body: string, tag?: string, data?: object }} payload
 * @returns {Promise<{ ok: boolean, status?: number, reason?: string }>}
 */
export async function sendApnsNotification(deviceToken, payload) {
  if (!apnsConfigured()) {
    return { ok: false, reason: 'apns_not_configured' }
  }
  const token = String(deviceToken || '').replace(/\s/g, '')
  if (!token || token.length < 32) {
    return { ok: false, reason: 'invalid_token' }
  }

  const bundleId = process.env.APNS_BUNDLE_ID || 'com.knockscout.app'
  const jwt = await getApnsJwt()
  const data = payload?.data && typeof payload.data === 'object' ? payload.data : {}
  const body = {
    aps: {
      alert: {
        title: String(payload?.title || 'KnockScout'),
        body: String(payload?.body || ''),
      },
      sound: 'default',
    },
    ...data,
    type: data.type || payload?.tag || undefined,
  }

  const url = `${apnsHost()}/3/device/${token}`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `bearer ${jwt}`,
      'apns-topic': bundleId,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  if (res.ok) return { ok: true, status: res.status }

  let reason = `http_${res.status}`
  try {
    const errBody = await sendJson(res, res.statusCode || 200, )
    if (errBody?.reason) reason = errBody.reason
  } catch {
    /* ignore */
  }
  return { ok: false, status: res.status, reason }
}

export function isApnsConfigured() {
  return apnsConfigured()
}

/** True when APNs says the token should be dropped. */
export function isApnsTokenGone(result) {
  if (!result || result.ok) return false
  const r = String(result.reason || '')
  return result.status === 410
    || r === 'BadDeviceToken'
    || r === 'Unregistered'
    || r === 'ExpiredToken'
}
