/**
 * Shared KV storage for user_tasks with read cache and optional write lock.
 */

import { kv, kvAvailable } from './kvBootstrap.js'
import { flags } from './flags.js'
import { withCollectionLock, writeKvArray } from './collectionLock.js'

export const TASKS_KV_KEY = 'user_tasks'
const LOCK_KEY = 'lock:user_tasks'

let fallbackStore = []
let readCache = null
let readCacheAt = 0
const READ_CACHE_MS = 3000

function invalidateReadCache() {
  readCache = null
  readCacheAt = 0
}

async function loadTasksArray() {
  if (!kvAvailable || !kv) return fallbackStore
  try {
    const data = await kv.get(TASKS_KV_KEY)
    const rows = typeof data === 'string' ? (data ? JSON.parse(data) : []) : data
    const result = Array.isArray(rows) ? rows : []
    fallbackStore = result
    return result
  } catch {
    return fallbackStore
  }
}

export async function getAllTasks({ fresh = false } = {}) {
  if (!fresh && readCache && Date.now() - readCacheAt < READ_CACHE_MS) {
    return readCache
  }
  const result = await loadTasksArray()
  fallbackStore = result
  readCache = result
  readCacheAt = Date.now()
  return result
}

export async function saveAllTasks(tasks) {
  return mutateTasks(() => tasks)
}

async function writeAllTasks(tasks) {
  invalidateReadCache()
  fallbackStore = tasks
  if (kvAvailable && kv) {
    await writeKvArray(kv, TASKS_KV_KEY, tasks)
  }
  return tasks
}

export async function mutateTasks(mutatorFn) {
  const run = async () => {
    const all = await loadTasksArray()
    const next = await mutatorFn(all)
    if (next === undefined || next === all) return all
    return writeAllTasks(next)
  }
  return withCollectionLock(LOCK_KEY, flags.TASKS_LOCK(), run)
}
