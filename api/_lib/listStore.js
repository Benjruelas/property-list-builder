/**
 * Shared KV storage for user_lists with read cache and optional write lock.
 */

import { kv, kvAvailable } from './kvBootstrap.js'
import { flags } from './flags.js'
import { withCollectionLock, writeKvArray } from './collectionLock.js'

export const LISTS_KV_KEY = 'user_lists'
const LOCK_KEY = 'lock:user_lists'

let fallbackStore = []
let readCache = null
let readCacheAt = 0
const READ_CACHE_MS = 3000

function invalidateReadCache() {
  readCache = null
  readCacheAt = 0
}

async function loadListsArray() {
  if (!kvAvailable || !kv) return fallbackStore
  try {
    const data = await kv.get(LISTS_KV_KEY)
    const lists = typeof data === 'string' ? (data ? JSON.parse(data) : null) : data
    const result = Array.isArray(lists) ? lists : []
    fallbackStore = result
    return result
  } catch {
    return fallbackStore
  }
}

export async function getAllLists({ fresh = false } = {}) {
  if (!fresh && readCache && Date.now() - readCacheAt < READ_CACHE_MS) {
    return readCache
  }
  const result = await loadListsArray()
  fallbackStore = result
  readCache = result
  readCacheAt = Date.now()
  return result
}

export async function saveAllLists(lists) {
  return mutateLists(() => lists)
}

async function writeAllLists(lists) {
  invalidateReadCache()
  fallbackStore = lists
  if (kvAvailable && kv) {
    await writeKvArray(kv, LISTS_KV_KEY, lists)
  }
  return lists
}

export async function mutateLists(mutatorFn) {
  const run = async () => {
    const all = await loadListsArray()
    const next = await mutatorFn(all)
    if (next === undefined || next === all) return all
    return writeAllLists(next)
  }
  return withCollectionLock(LOCK_KEY, flags.LISTS_LOCK(), run)
}
