#!/usr/bin/env node
/**
 * One-off cleanup for idempotency keys that were stored with no TTL.
 * Do not run this until the owner approves. Dry-run unless APPLY=1.
 *
 *   REDIS_URL=... node scripts/cleanup-idempotency-keys.mjs
 *   REDIS_URL=... APPLY=1 node scripts/cleanup-idempotency-keys.mjs
 *
 * Age is Redis OBJECT IDLETIME (seconds since the last read or write).
 * The payloads do not store a created-at.
 *
 * Default APPLY:
 * - DEL idempotency-res:* and idempotency:* keys idle for at least 24h
 * - EXPIRE younger no-TTL keys for the rest of that 24h window
 * - Leave every other key, and any idempotency key that already has a TTL
 *
 * DELETE_ALL_NO_TTL=1 with APPLY=1 also deletes no-TTL idempotency keys
 * younger than 24h. Leave it unset unless the owner wants that memory back
 * immediately and accepts losing in-window replays.
 */
import { createClient } from 'redis'
import {
  idempotencyCleanupAction,
  idempotencyExpireSeconds,
  isIdempotencyCleanupKey,
} from '../api/_lib/idempotencyCleanup.js'

const apply = process.env.APPLY === '1'
const deleteAllNoTtl = process.env.DELETE_ALL_NO_TTL === '1'

if (!process.env.REDIS_URL) {
  console.error('Set REDIS_URL. This script does nothing without it, and APPLY=1 is required to write.')
  process.exit(1)
}

const client = createClient({ url: process.env.REDIS_URL })
client.on('error', (err) => {
  console.error('[cleanup-idempotency] Redis error:', err?.message || err)
})
await client.connect()

const counts = { scanned: 0, delete: 0, expire: 0, skip: 0, unknownAge: 0, errors: 0 }
const sample = []

async function scan(match) {
  const keys = []
  for await (const batch of client.scanIterator({ MATCH: match, COUNT: 200 })) {
    const list = Array.isArray(batch) ? batch : [batch]
    for (const key of list) {
      if (isIdempotencyCleanupKey(key)) keys.push(String(key))
    }
  }
  return keys
}

try {
  const keys = [...new Set([
    ...(await scan('idempotency-res:*')),
    ...(await scan('idempotency:*')),
  ])]

  for (const key of keys) {
    if (!isIdempotencyCleanupKey(key)) continue
    counts.scanned += 1
    let ttl = -2
    let idleSec = Number.NaN
    try {
      ttl = Number(await client.ttl(key))
      const idleRaw = await client.sendCommand(['OBJECT', 'IDLETIME', key])
      idleSec = Number(idleRaw)
    } catch (err) {
      counts.errors += 1
      if (sample.length < 30) sample.push({ key, error: err?.message || String(err) })
      continue
    }
    if (!Number.isFinite(idleSec)) counts.unknownAge += 1
    const action = idempotencyCleanupAction(key, { ttl, idleSec, deleteAllNoTtl })
    counts[action] += 1
    if (sample.length < 30) sample.push({ key, ttl, idleSec, action })
    if (!apply || action === 'skip') continue
    if (action === 'delete') {
      await client.del(key)
    } else if (action === 'expire') {
      await client.expire(key, idempotencyExpireSeconds(idleSec))
    }
  }
} finally {
  await client.quit()
}

console.log(JSON.stringify({
  dryRun: !apply,
  apply,
  deleteAllNoTtl,
  ...counts,
  sample,
}, null, 2))
