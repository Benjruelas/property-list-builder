/**
 * Shared lock settings for whole-collection KV writes.
 * Callers must not fall back to an unlocked write when the lock is busy.
 */

import { kvAvailable } from './kvBootstrap.js'
import { withKvLock } from './kvLock.js'
import { KvLockUnavailableError } from './kvLockErrors.js'

export const COLLECTION_LOCK = { ttlMs: 15000, maxWaitMs: 20000 }

export async function withCollectionLock(lockKey, enabled, run, opts = COLLECTION_LOCK) {
  if (!kvAvailable || !enabled) return run()
  const locked = await withKvLock(lockKey, run, opts)
  if (locked !== null) return locked
  throw new KvLockUnavailableError(lockKey)
}

export async function writeKvArray(kv, key, rows) {
  try {
    await kv.set(key, rows)
  } catch {
    await kv.set(key, JSON.stringify(rows))
  }
}
