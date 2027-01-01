/**
 * KV storage for email/SMS outreach templates.
 */

import { readLocalDevArray, writeLocalDevArray } from './localDevPersistence.js'
import { kv, kvAvailable } from './kvBootstrap.js'
import { withCollectionLock, writeKvArray } from './collectionLock.js'

export const OUTREACH_TEMPLATES_KV_KEY = 'outreach_templates'
const LOCK_KEY = 'lock:outreach_templates'

let fallbackTemplates = []

async function loadArray(key, fallback) {
  if (!kvAvailable || !kv) {
    return readLocalDevArray(key, fallback)
  }
  try {
    const data = await kv.get(key)
    const parsed = typeof data === 'string' ? (data ? JSON.parse(data) : null) : data
    const result = Array.isArray(parsed) ? parsed : []
    if (result.length > 0) return result
    return readLocalDevArray(key, fallback)
  } catch {
    return readLocalDevArray(key, fallback)
  }
}

export async function getAllOutreachTemplates() {
  const result = await loadArray(OUTREACH_TEMPLATES_KV_KEY, fallbackTemplates)
  fallbackTemplates = result
  return result
}

export async function saveAllOutreachTemplates(templates) {
  return mutateOutreachTemplates(() => templates)
}

async function writeAllOutreachTemplates(templates) {
  fallbackTemplates = templates
  await writeLocalDevArray(OUTREACH_TEMPLATES_KV_KEY, templates)
  if (!kvAvailable || !kv) return templates
  await writeKvArray(kv, OUTREACH_TEMPLATES_KV_KEY, templates)
  return templates
}

export async function mutateOutreachTemplates(mutatorFn) {
  const run = async () => {
    const all = await loadArray(OUTREACH_TEMPLATES_KV_KEY, fallbackTemplates)
    fallbackTemplates = all
    const next = await mutatorFn(all)
    if (next === undefined || next === all) return all
    return writeAllOutreachTemplates(next)
  }
  return withCollectionLock(LOCK_KEY, true, run)
}
