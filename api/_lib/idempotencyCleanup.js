/**
 * Decisions for scripts/cleanup-idempotency-keys.mjs.
 * Age is Redis OBJECT IDLETIME, because the stored payloads have no created-at.
 * The script is not run from the app. The owner runs it after approving.
 */

export const IDEMPOTENCY_KEY_PREFIXES = ['idempotency-res:', 'idempotency:']
export const IDEMPOTENCY_MAX_AGE_SEC = 24 * 60 * 60

export function isIdempotencyCleanupKey(key) {
  const name = String(key || '')
  return IDEMPOTENCY_KEY_PREFIXES.some((prefix) => name.startsWith(prefix))
}

/**
 * @returns {'delete'|'expire'|'skip'}
 * delete — idle at least 24h, past the replay window.
 * expire — no TTL, last access inside 24h. Set the remaining window.
 * skip — any other key, a key that already has a TTL, or an unknown age.
 * deleteAllNoTtl deletes every no-TTL idempotency key, including young ones.
 */
export function idempotencyCleanupAction(key, { ttl, idleSec, deleteAllNoTtl = false } = {}) {
  if (!isIdempotencyCleanupKey(key)) return 'skip'
  const ttlNum = Number(ttl)
  if (deleteAllNoTtl && ttlNum === -1) return 'delete'
  const idle = Number(idleSec)
  if (!Number.isFinite(idle) || idle < 0) return 'skip'
  if (idle >= IDEMPOTENCY_MAX_AGE_SEC) return 'delete'
  if (ttlNum === -1) return 'expire'
  return 'skip'
}

export function idempotencyExpireSeconds(idleSec) {
  const idle = Math.max(0, Math.floor(Number(idleSec) || 0))
  return Math.max(1, IDEMPOTENCY_MAX_AGE_SEC - Math.min(idle, IDEMPOTENCY_MAX_AGE_SEC))
}
