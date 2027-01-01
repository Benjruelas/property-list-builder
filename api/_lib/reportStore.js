/**
 * KV storage for lead photo reports.
 */

import { readLocalDevArray, writeLocalDevArray } from './localDevPersistence.js'
import { kv, kvAvailable } from './kvBootstrap.js'
import { withCollectionLock, writeKvArray } from './collectionLock.js'

export const REPORTS_KV_KEY = 'user_photo_reports'
export const REPORT_TEMPLATES_KV_KEY = 'report_templates'
const REPORTS_LOCK_KEY = 'lock:user_photo_reports'

let fallbackReports = []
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

export async function getAllPhotoReports() {
  const result = await loadArray(REPORTS_KV_KEY, fallbackReports)
  fallbackReports = result
  return result
}

export async function saveAllPhotoReports(reports) {
  return mutatePhotoReports(() => reports)
}

async function writeAllPhotoReports(reports) {
  fallbackReports = reports
  await writeLocalDevArray(REPORTS_KV_KEY, reports)
  if (!kvAvailable || !kv) return reports
  await writeKvArray(kv, REPORTS_KV_KEY, reports)
  return reports
}

export async function mutatePhotoReports(mutatorFn) {
  const run = async () => {
    const all = await loadArray(REPORTS_KV_KEY, fallbackReports)
    fallbackReports = all
    const next = await mutatorFn(all)
    if (next === undefined || next === all) return all
    return writeAllPhotoReports(next)
  }
  return withCollectionLock(REPORTS_LOCK_KEY, true, run)
}

export async function getPhotoReportById(reportId) {
  const all = await getAllPhotoReports()
  const index = all.findIndex((r) => r.id === reportId)
  if (index === -1) return { report: null, index: -1, all }
  return { report: all[index], index, all }
}

export async function updatePhotoReportAtIndex(_all, _index, report) {
  if (!report?.id) return report
  await mutatePhotoReports((fresh) => {
    const idx = fresh.findIndex((row) => row.id === report.id)
    if (idx === -1) return undefined
    const next = fresh.slice()
    next[idx] = report
    return next
  })
  return report
}

export async function getAllReportTemplates() {
  const result = await loadArray(REPORT_TEMPLATES_KV_KEY, fallbackTemplates)
  fallbackTemplates = result
  return result
}

export async function saveAllReportTemplates(templates) {
  fallbackTemplates = templates
  if (!kvAvailable || !kv) return
  try {
    await kv.set(REPORT_TEMPLATES_KV_KEY, templates).catch(() =>
      kv.set(REPORT_TEMPLATES_KV_KEY, JSON.stringify(templates))
    )
  } catch (e) {
    console.warn('KV save failed (report_templates)', e.message)
  }
}
