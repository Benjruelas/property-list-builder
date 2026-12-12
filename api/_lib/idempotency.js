/**
 * Idempotency helpers for side-effecting operations (webhooks, email, PDF, offline outbox).
 */

import { kv, kvAvailable } from './kvBootstrap.js'

const PREFIX = 'idempotency:'
const RESPONSE_PREFIX = 'idempotency-res:'

export async function claimIdempotencyKey(key, { ttlSec = 86400 } = {}) {
  if (!key) return true
  if (!kvAvailable || !kv) return true
  const full = `${PREFIX}${key}`
  try {
    if (typeof kv.set === 'function') {
      const opts = ttlSec ? { nx: true, ex: ttlSec } : { nx: true }
      const ok = await kv.set(full, '1', opts)
      return ok === 'OK' || ok === true
    }
  } catch {
    return true
  }
  return true
}

const STRIPE_DONE = 'done'
const STRIPE_PENDING = 'pending'
const STRIPE_TTL_SEC = 7 * 86400
const STRIPE_PENDING_TTL_SEC = 300

function stripeEventKey(eventId) {
  return `${PREFIX}stripe:${eventId}`
}

function stripeMarker(raw) {
  if (raw == null) return ''
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        return String(JSON.parse(trimmed))
      } catch {
        return trimmed
      }
    }
    return trimmed
  }
  return String(raw)
}

/**
 * Reserve a Stripe event without marking it processed.
 * 'claimed' — this attempt may handle it.
 * 'duplicate' — a previous attempt finished successfully.
 * 'in_progress' — another attempt still holds the pending reservation.
 *
 * The reservation is pending only. Call completeStripeEvent after success,
 * or releaseStripeEvent if handling throws, so Stripe retries are not deduped away.
 */
export async function beginStripeEvent(eventId) {
  if (!eventId) return 'claimed'
  if (!kvAvailable || !kv || typeof kv.set !== 'function') return 'claimed'
  const full = stripeEventKey(eventId)
  try {
    const ok = await kv.set(full, STRIPE_PENDING, { nx: true, ex: STRIPE_PENDING_TTL_SEC })
    if (ok === 'OK' || ok === true) return 'claimed'
    const marker = stripeMarker(await kv.get(full))
    if (marker === STRIPE_DONE || marker === '1') return 'duplicate'
    return 'in_progress'
  } catch {
    return 'claimed'
  }
}

/** Record the event as processed. Only call this after handling succeeds. */
export async function completeStripeEvent(eventId) {
  if (!eventId || !kvAvailable || !kv || typeof kv.set !== 'function') return
  try {
    await kv.set(stripeEventKey(eventId), STRIPE_DONE, { ex: STRIPE_TTL_SEC })
  } catch (e) {
    console.warn('[idempotency] complete stripe event failed', e?.message || e)
    throw e
  }
}

/** Drop a pending reservation so a failed delivery can be retried. */
export async function releaseStripeEvent(eventId) {
  if (!eventId || !kvAvailable || !kv) return
  const full = stripeEventKey(eventId)
  try {
    const marker = stripeMarker(await kv.get(full))
    if (marker !== STRIPE_PENDING) return
    if (typeof kv.del === 'function') await kv.del(full)
  } catch (e) {
    console.warn('[idempotency] release stripe event failed', e?.message || e)
  }
}

export async function claimStripeEvent(eventId) {
  return beginStripeEvent(eventId) === 'claimed'
}

function responseKey(key) {
  return `${RESPONSE_PREFIX}${key}`
}

export async function getIdempotentResponse(key) {
  if (!key || !kvAvailable || !kv) return null
  try {
    const raw = await kv.get(responseKey(key))
    if (!raw) return null
    if (typeof raw === 'string') return JSON.parse(raw)
    return raw
  } catch {
    return null
  }
}

export async function storeIdempotentResponse(key, status, body, { ttlSec = 86400 } = {}) {
  if (!key || !kvAvailable || !kv) return
  try {
    const payload = JSON.stringify({ status, body })
    if (ttlSec) {
      await kv.set(responseKey(key), payload, { ex: ttlSec })
    } else {
      await kv.set(responseKey(key), payload)
    }
  } catch (e) {
    console.warn('[idempotency] store response failed', e?.message || e)
  }
}

/**
 * Read Idempotency-Key from request headers (case-insensitive).
 */
export function readIdempotencyKey(req) {
  const headers = req?.headers || {}
  const raw =
    headers['idempotency-key']
    || headers['Idempotency-Key']
    || headers['IDEMPOTENCY-KEY']
  if (!raw) return null
  const key = String(Array.isArray(raw) ? raw[0] : raw).trim().slice(0, 200)
  return key || null
}

/**
 * Begin an idempotent mutation. Call before side effects.
 * If `{ replay: true }`, the response was already written — return immediately.
 *
 * @returns {Promise<{ key: string|null, replay: boolean }>}
 */
export async function beginIdempotent(req, res, scope) {
  const clientKey = readIdempotencyKey(req)
  if (!clientKey) return { key: null, replay: false }

  const scopedKey = `${scope}:${clientKey}`
  const cached = await getIdempotentResponse(scopedKey)
  if (cached && typeof cached.status === 'number') {
    res.status(cached.status).json(cached.body)
    return { key: scopedKey, replay: true }
  }

  const claimed = await claimIdempotencyKey(scopedKey, { ttlSec: 86400 })
  if (!claimed) {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 50 * (i + 1)))
      const again = await getIdempotentResponse(scopedKey)
      if (again && typeof again.status === 'number') {
        res.status(again.status).json(again.body)
        return { key: scopedKey, replay: true }
      }
    }
    res.status(409).json({ error: 'Idempotent request in progress. Retry shortly.' })
    return { key: scopedKey, replay: true }
  }

  return { key: scopedKey, replay: false }
}

/** Persist the successful response for later replays. */
export async function finishIdempotent(key, status, body) {
  if (!key) return
  await storeIdempotentResponse(key, status, body, { ttlSec: 86400 })
}

/**
 * Run a mutating handler exactly once per Idempotency-Key.
 * On replay, returns the stored JSON response.
 *
 * @param {object} req
 * @param {object} res
 * @param {string} scope - e.g. 'lists', 'leads', 'paths'
 * @param {() => Promise<{ status?: number, body: object }>} handler
 *   Handler must return { status, body } and NOT write to res itself.
 */
export async function withIdempotency(req, res, scope, handler) {
  const idem = await beginIdempotent(req, res, scope)
  if (idem.replay) return res

  const result = await handler()
  const status = result?.status || 200
  const body = result?.body ?? result
  await finishIdempotent(idem.key, status, body)
  return res.status(status).json(body)
}
