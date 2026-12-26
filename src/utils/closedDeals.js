/**
 * Legacy closed deals archive — snapshots written before Won/Lost stayed on the pipe.
 * Active path: deal.status is `closed` (Won) or `lost`. Migration restores archives once.
 */

import { isTerminalDealStatus } from './dealStatuses'

const STORAGE_KEY = 'closed_deals'
export const ARCHIVE_RESTORE_FLAG = 'closed_deals_restored_to_pipe_v1'

export function loadClosedDeals() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return []
    const parsed = JSON.parse(stored)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveClosedDeals(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : []))
  } catch (e) {
    console.error('Error saving closed deals:', e)
  }
}

export function clearClosedDeals() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch (e) {
    console.error('Error clearing closed deals:', e)
  }
}

export function addClosedDeal(record) {
  if (!record?.id) return
  const list = loadClosedDeals()
  saveClosedDeals([...list.filter((r) => r.id !== record.id), record])
}

export function removeClosedDeal(id) {
  if (!id) return
  saveClosedDeals(loadClosedDeals().filter((r) => r.id !== id))
}

export function getClosedDealById(id) {
  if (!id) return null
  return loadClosedDeals().find((r) => r.id === id) || null
}

export function buildClosedDealRecord({ deal, lead, pipeline, stageTime }) {
  const now = Date.now()
  return {
    id: deal.id,
    dealId: deal.id,
    leadId: deal.leadId,
    closedAt: now,
    closedFrom: {
      pipelineId: pipeline?.id || null,
      title: pipeline?.title || 'Pipes',
      isLocal: !pipeline?.ownerId,
      columns: pipeline?.columns || [],
    },
    deal: { ...deal },
    lead: lead ? { ...lead } : null,
    stageTime: stageTime || deal.cumulativeTimeByStatus || {},
  }
}

/**
 * Build deal objects to restore onto pipelines from local archive snapshots.
 * Returns { byPipelineId: Map<string, deal[]>, orphans: deal[] } — orphans need a fallback pipe.
 */
export function planClosedDealsRestore(archives = [], pipelines = []) {
  const existingIds = new Set()
  for (const p of pipelines || []) {
    for (const d of p.deals || []) {
      if (d?.id) existingIds.add(String(d.id))
    }
  }

  const byPipelineId = new Map()
  const orphans = []

  for (const record of archives || []) {
    const deal = record?.deal
    if (!deal?.id) continue
    if (existingIds.has(String(deal.id))) continue

    const now = Date.now()
    const restored = {
      ...deal,
      status: isTerminalDealStatus(deal.status) ? deal.status : 'closed',
      statusEnteredAt: deal.statusEnteredAt || record.closedAt || now,
      cumulativeTimeByStatus: record.stageTime || deal.cumulativeTimeByStatus || {},
      updatedAt: now,
    }

    const pipelineId = record.closedFrom?.pipelineId
    const target = pipelineId && (pipelines || []).some((p) => p.id === pipelineId)
      ? pipelineId
      : null

    if (target) {
      const list = byPipelineId.get(target) || []
      list.push(restored)
      byPipelineId.set(target, list)
    } else {
      orphans.push(restored)
    }
    existingIds.add(String(deal.id))
  }

  return { byPipelineId, orphans }
}

/**
 * One-time: restore local closed_deals onto API pipelines as status closed/lost, then clear archive.
 * @returns {{ restored: number, skipped: boolean }}
 */
export async function restoreClosedDealsToPipelines({
  getToken,
  pipelines,
  updatePipeline,
  canWritePipeline,
}) {
  if (typeof localStorage !== 'undefined' && localStorage.getItem(ARCHIVE_RESTORE_FLAG) === '1') {
    return { restored: 0, skipped: true }
  }

  const archives = loadClosedDeals()
  if (!archives.length) {
    try {
      localStorage.setItem(ARCHIVE_RESTORE_FLAG, '1')
    } catch { /* ignore */ }
    return { restored: 0, skipped: false }
  }

  const writable = (pipelines || []).filter((p) => (canWritePipeline ? canWritePipeline(p) : true))
  const { byPipelineId, orphans } = planClosedDealsRestore(archives, pipelines)

  let restored = 0
  const fallback = writable[0] || null

  for (const [pipelineId, deals] of byPipelineId) {
    const pipe = writable.find((p) => p.id === pipelineId) || (pipelines || []).find((p) => p.id === pipelineId)
    if (!pipe || (canWritePipeline && !canWritePipeline(pipe))) {
      orphans.push(...deals)
      continue
    }
    const nextDeals = [...(pipe.deals || []), ...deals]
    await updatePipeline(getToken, pipelineId, { deals: nextDeals })
    restored += deals.length
  }

  if (orphans.length && fallback) {
    const nextDeals = [...(fallback.deals || []), ...orphans]
    await updatePipeline(getToken, fallback.id, { deals: nextDeals })
    restored += orphans.length
  }

  clearClosedDeals()
  try {
    localStorage.setItem(ARCHIVE_RESTORE_FLAG, '1')
  } catch { /* ignore */ }

  return { restored, skipped: false }
}

export const MIGRATION_FLAG = 'leads_deals_v2_migrated'

export function runLeadsDealsFreshStartMigration() {
  if (localStorage.getItem(MIGRATION_FLAG) === '1') return false

  try {
    localStorage.removeItem('deal_pipeline_leads')
    localStorage.removeItem('closed_leads')
    localStorage.setItem(MIGRATION_FLAG, '1')
    return true
  } catch {
    return false
  }
}

export async function runApiPipelinesFreshStartMigration(getToken, pipelines, updatePipeline) {
  if (localStorage.getItem(MIGRATION_FLAG) === '1') return { migrated: false, cleared: 0 }

  let cleared = 0
  for (const p of pipelines || []) {
    if (p.canonicalType === 'deals') continue
    const hasLegacy = (p.leads?.length > 0) || (p.deals?.length > 0 && p.leads?.length > 0)
    const hasLeads = Array.isArray(p.leads) && p.leads.length > 0
    if (hasLeads || hasLegacy) {
      try {
        await updatePipeline(getToken, p.id, { deals: [] })
        cleared++
      } catch (e) {
        console.warn('Migration clear pipeline failed', p.id, e)
      }
    }
  }

  localStorage.removeItem('deal_pipeline_leads')
  localStorage.removeItem('closed_leads')
  localStorage.setItem(MIGRATION_FLAG, '1')
  return { migrated: true, cleared }
}
