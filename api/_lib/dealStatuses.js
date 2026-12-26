import { normalizeAutoTaskTemplates } from './statusAutoTasks.js'
import { STATUS_COLOR_PALETTE, resolveStatusColor } from './statusColorPalette.js'

export const DEFAULT_DEAL_STATUSES = [
  { id: 'open', label: 'Open', color: STATUS_COLOR_PALETTE[0] },
  { id: 'pending', label: 'Pending', color: STATUS_COLOR_PALETTE[2] },
  { id: 'closed', label: 'Won', color: STATUS_COLOR_PALETTE[3] },
  { id: 'lost', label: 'Lost', color: STATUS_COLOR_PALETTE[4] },
]

export const PROTECTED_DEAL_STATUS_IDS = new Set(['open', 'closed', 'lost'])

export const TERMINAL_DEAL_STATUS_IDS = new Set(['closed', 'lost'])

export function isWonDealStatus(statusId) {
  return String(statusId || '') === 'closed'
}

export function isLostDealStatus(statusId) {
  return String(statusId || '') === 'lost'
}

export function isTerminalDealStatus(statusId) {
  return TERMINAL_DEAL_STATUS_IDS.has(String(statusId || ''))
}

function normalizeClosedLabel(id, label) {
  if (id === 'closed' && String(label).trim().toLowerCase() === 'closed') {
    return 'Won'
  }
  return label
}

export function normalizeDealStatuses(input) {
  const source = Array.isArray(input) ? input : []
  const defaultsById = new Map(DEFAULT_DEAL_STATUSES.map((status) => [status.id, status]))
  const byId = new Map()

  for (const raw of source) {
    if (!raw || typeof raw !== 'object') continue
    const id = String(raw.id || '').trim().toLowerCase()
    let label = String(raw.label || '').trim()
    if (!id || !/^[a-z][a-z0-9_]{0,31}$/.test(id)) continue
    label = normalizeClosedLabel(id, label)
    if (!label || label.length > 40) continue
    const previous = byId.get(id) || defaultsById.get(id) || {}
    const fallback = previous.color || STATUS_COLOR_PALETTE[byId.size % STATUS_COLOR_PALETTE.length]
    const color = resolveStatusColor(raw.color, fallback)
    const autoTasks = normalizeAutoTaskTemplates(raw.autoTasks)
    byId.set(id, { id, label, color, autoTasks })
  }

  if (!byId.has('open')) byId.set('open', { ...defaultsById.get('open'), autoTasks: [] })
  if (!byId.has('closed')) byId.set('closed', { ...defaultsById.get('closed'), autoTasks: [] })
  if (!byId.has('lost')) byId.set('lost', { ...defaultsById.get('lost'), autoTasks: [] })

  const ordered = [...byId.values()].filter(
    (status) => status.id !== 'open' && status.id !== 'closed' && status.id !== 'lost',
  )
  ordered.unshift(byId.get('open'))
  ordered.push(byId.get('closed'))
  ordered.push(byId.get('lost'))
  return ordered
}

export function resolveAllowedDealStatusIds(ctx, userAppSettings) {
  if (ctx?.team) {
    if (ctx.team.dealStatuses?.length) {
      return new Set(normalizeDealStatuses(ctx.team.dealStatuses).map((status) => status.id))
    }
    return new Set(DEFAULT_DEAL_STATUSES.map((status) => status.id))
  }
  if (userAppSettings?.dealStatuses?.length) {
    return new Set(normalizeDealStatuses(userAppSettings.dealStatuses).map((status) => status.id))
  }
  return new Set(DEFAULT_DEAL_STATUSES.map((status) => status.id))
}

export function isLegacyDealColumnId(statusId) {
  return /^col-\d+$/.test(String(statusId || ''))
}

export function normalizeDealStatusValue(value, existing, allowedIds) {
  if (value === undefined || value === null || value === '') {
    return existing?.status || 'open'
  }
  const status = String(value).trim()
  if (!allowedIds.has(status)) {
    throw new Error(`Invalid deal status: ${status}`)
  }
  return status
}

/**
 * Coerce a deal status into an allowed id.
 * Legacy `col-N` / empty values map to fallback; other unknown ids stay invalid (null).
 */
export function coerceDealStatus(value, allowedIds, fallback = 'open') {
  const status = String(value ?? '').trim()
  if (allowedIds.has(status)) return status
  if (!status || isLegacyDealColumnId(status)) {
    return allowedIds.has(fallback) ? fallback : ([...allowedIds][0] || 'open')
  }
  return null
}
