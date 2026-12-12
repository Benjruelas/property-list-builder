import { getDealStatusMeta } from './dealStatuses'

/**
 * Build stage columns for a single pipeline's deal board.
 * Prefers global dealStatuses; falls back to pipeline.columns.
 */
export function resolveDealBoardColumns(dealStatuses = [], pipelineColumns = []) {
  if (Array.isArray(dealStatuses) && dealStatuses.length > 0) {
    return dealStatuses.map((s) => ({
      id: s.id,
      name: s.label || s.name || s.id,
      color: s.color,
    }))
  }
  return (pipelineColumns || []).map((c) => ({
    id: c.id,
    name: c.name || c.label || c.id,
    color: c.color || getDealStatusMeta(c.id)?.color,
  }))
}

/**
 * @param {object[]} deals
 * @param {{ id: string }[]} columns
 */
export function groupDealsByStage(deals = [], columns = []) {
  const cols = (columns || []).map((col) => ({
    id: col.id,
    name: col.name,
    color: col.color,
    deals: [],
  }))
  const byId = new Map(cols.map((c) => [c.id, c]))
  const fallback = cols[0]

  for (const deal of deals || []) {
    if (!deal?.id) continue
    const col = byId.get(deal.status) || fallback
    if (col) col.deals.push(deal)
  }

  return cols
}
