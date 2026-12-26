import { getLeadStatus } from './leadStatuses'

/**
 * Group leads into status columns for the Leads board view.
 * @param {object[]} leads
 * @param {{ id: string }[]} statuses
 * @param {Map<string, number>|Record<string, number>} dealCountByLead
 */
export function groupLeadsByStatus(leads = [], statuses = [], dealCountByLead = new Map()) {
  const columns = (statuses || []).map((status) => ({
    id: status.id,
    label: status.label,
    color: status.color,
    leads: [],
  }))
  const byId = new Map(columns.map((col) => [col.id, col]))
  const getCount = (leadId) => {
    if (!dealCountByLead) return 0
    if (typeof dealCountByLead.get === 'function') return dealCountByLead.get(leadId) || 0
    return dealCountByLead[leadId] || 0
  }

  for (const lead of leads || []) {
    if (!lead?.id) continue
    const statusId = getLeadStatus(lead, getCount(lead.id), statuses)
    const col = byId.get(statusId) || byId.get(statuses[0]?.id)
    if (col) col.leads.push(lead)
  }

  return columns
}

/**
 * Converted requires at least one deal. Other statuses are always allowed.
 */
export function canMoveLeadToStatus(lead, nextStatusId, dealCount = 0) {
  if (!lead?.id || !nextStatusId) return false
  if (nextStatusId === 'converted' && !(dealCount > 0)) return false
  return true
}
