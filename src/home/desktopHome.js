/**
 * Desktop website shell. Phones and the Capacitor app stay map-first.
 * Home reads stored records only. It must not call Landstats, parcel, or occupancy.
 */

import { PLAN_LABELS, trialRemainingLabel } from '../utils/billing'
import { buildDealCountByLeadId } from '../utils/deals'
import { formatTaskScheduledDate, getTaskDueTimestamp } from '../utils/leadTasks'
import { getLeadStatus, getLeadStatusMeta } from '../utils/leadStatuses'
import { displayLeadName } from '../utils/leads'
import { listParcelCount, parcelCountLabel } from '../utils/listParcelCount'
import { QUOTE_STATUS_LABELS } from '../utils/quoteMath'

export const DESKTOP_HOME_MIN_WIDTH = 1024

/** Stored-data endpoints Home may call. Parcel and occupancy are not on this list. */
export const HOME_RECORD_ENDPOINTS = ['/quotes', '/photo-reports', '/forms', '/tasks', '/activity']

const NAV_ITEMS = [
  { id: 'home', label: 'Home', feature: null },
  { id: 'map', label: 'Map', feature: null },
  { id: 'lists', label: 'Lists', feature: 'lists' },
  { id: 'leads', label: 'Leads', feature: 'leads' },
  { id: 'deals', label: 'Deals', feature: 'deals' },
  { id: 'tasks', label: 'Tasks', feature: 'tasks' },
  { id: 'schedule', label: 'Schedule', feature: 'schedule' },
  { id: 'quotes', label: 'Quotes', feature: 'quotes' },
  { id: 'forms', label: 'Forms', feature: 'forms' },
  { id: 'reports', label: 'Reports', feature: 'reports' },
  { id: 'paths', label: 'Paths', feature: 'paths' },
  { id: 'outreach', label: 'Outreach', feature: 'outreach' },
  { id: 'activity', label: 'Activity', feature: 'activity' },
  { id: 'team', label: 'Team', feature: 'team' },
  { id: 'settings', label: 'Settings', feature: null },
]

const QUOTE_PENDING = new Set(['draft', 'sent', 'viewed', 'change_requested'])
const REPORT_PENDING = new Set(['draft', 'sent', 'viewed'])

export function shouldUseDesktopHome({ width, native } = {}) {
  if (native) return false
  return Number(width) >= DESKTOP_HOME_MIN_WIDTH
}

/** lat/lng, ?map=1, or a map hash. Panel links such as ?notify= stay on Home. */
export function isMapDeepLink(search = '', hash = '') {
  const raw = String(search || '')
  const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw)
  if (params.get('map') === '1') return true
  const lat = Number(params.get('lat'))
  const lng = Number(params.get('lng'))
  if (Number.isFinite(lat) && Number.isFinite(lng) && params.has('lat') && params.has('lng')) return true
  return /^#\d+(?:\.\d+)?\/-?\d+(?:\.\d+)?\/-?\d+(?:\.\d+)?/.test(String(hash || ''))
}

/**
 * 'home' or 'map' when the desktop shell applies.
 * null means the current map-first experience (phone or iOS shell).
 */
export function resolveDesktopSurface({ width, native, search = '', hash = '' } = {}) {
  if (!shouldUseDesktopHome({ width, native })) return null
  return isMapDeepLink(search, hash) ? 'map' : 'home'
}

function stamp(value) {
  const n = Date.parse(value || '')
  return Number.isFinite(n) ? n : 0
}

function recent(items, limit = 5) {
  return [...(items || [])]
    .sort((a, b) => stamp(b.updatedAt || b.createdAt || b.sentAt) - stamp(a.updatedAt || a.createdAt || a.sentAt))
    .slice(0, limit)
}

function homeRole(teamMembership) {
  if (!teamMembership) return 'solo'
  if (teamMembership.role === 'admin' || teamMembership.role === 'owner') return 'admin'
  return 'member'
}

function allow(canAccess, feature) {
  if (!feature || feature === 'team') return true
  if (typeof canAccess !== 'function') return true
  return canAccess(feature) !== false
}

function planCard(billing, billingLoading) {
  if (!billing) {
    return {
      id: 'plan',
      title: 'Plan',
      visible: true,
      locked: false,
      empty: true,
      emptyText: billingLoading ? 'Plan details are still loading.' : 'Plan details are unavailable.',
      summary: '',
      items: [],
    }
  }
  const locked = billing.source === 'expired_trial'
  const planName = PLAN_LABELS[billing.plan] || 'Starter'
  let summary = planName
  if (billing.source === 'trial') {
    summary = trialRemainingLabel(billing.trialEndsAt) || `${planName} trial`
  } else if (locked) {
    summary = 'Trial ended'
  } else if (billing.source === 'grandfathered' || billing.grandfathered) {
    summary = `${planName} (legacy)`
  } else if (billing.source === 'stripe' && billing.status) {
    summary = `${planName} · ${String(billing.status).replace(/_/g, ' ')}`
  }
  const items = []
  if (locked) {
    items.push({
      id: 'lock',
      primary: 'Quotes, forms, and reports are locked',
      secondary: 'The Starter plan is active until you subscribe.',
    })
  } else if (billing.entitlements) {
    items.push({
      id: 'features',
      primary: 'Quotes, forms, and reports',
      secondary: billing.entitlements.quotes ? 'Included' : 'Not on this plan',
    })
    items.push({
      id: 'teams',
      primary: 'Teams',
      secondary: billing.entitlements.teams ? 'Included' : 'Not on this plan',
    })
  }
  if (billing.seatQuantity > 1) {
    items.push({ id: 'seats', primary: 'Seats', secondary: String(billing.seatQuantity) })
  }
  return {
    id: 'plan',
    title: 'Plan',
    visible: true,
    locked,
    empty: items.length === 0 && !summary,
    emptyText: 'No plan on file.',
    summary,
    items,
  }
}

function listCard(lists, visible) {
  const rows = lists || []
  const parcels = rows.reduce((sum, list) => sum + listParcelCount(list), 0)
  return {
    id: 'lists',
    title: 'Lists',
    visible,
    locked: false,
    empty: rows.length === 0,
    emptyText: 'No lists yet. Create one to start saving parcels.',
    summary: rows.length
      ? `${rows.length} ${rows.length === 1 ? 'list' : 'lists'} · ${parcelCountLabel(parcels)}`
      : '',
    items: recent(rows).map((list) => ({
      id: list.id,
      primary: list.name || 'Untitled list',
      secondary: parcelCountLabel(listParcelCount(list)),
    })),
  }
}

function leadCard(leads, leadStatuses, pipelines, visible) {
  const rows = leads || []
  const dealCounts = buildDealCountByLeadId(pipelines)
  const counts = new Map()
  let active = 0
  for (const lead of rows) {
    const id = getLeadStatus(lead, dealCounts.get(lead.id) || 0, leadStatuses)
    const label = getLeadStatusMeta(id, leadStatuses)?.label || id
    counts.set(label, (counts.get(label) || 0) + 1)
    if (id !== 'converted' && id !== 'lost') active += 1
  }
  const breakdown = [...counts.entries()].map(([label, n]) => `${n} ${label}`).join(' · ')
  const summary = rows.length ? [`${active} active`, breakdown].filter(Boolean).join(' · ') : ''
  return {
    id: 'leads',
    title: 'Leads',
    visible,
    locked: false,
    empty: rows.length === 0,
    emptyText: 'No leads yet. Convert a parcel from the map when you are ready.',
    summary,
    items: recent(rows).map((lead) => {
      const statusId = getLeadStatus(lead, dealCounts.get(lead.id) || 0, leadStatuses)
      return {
        id: lead.id,
        primary: displayLeadName(lead),
        secondary: getLeadStatusMeta(statusId, leadStatuses)?.label || statusId,
      }
    }),
  }
}

function dealCard(pipelines, visible) {
  const deals = []
  for (const pipeline of pipelines || []) {
    for (const deal of pipeline.deals || []) {
      deals.push({ ...deal, pipelineName: pipeline.title || pipeline.name || '' })
    }
  }
  return {
    id: 'deals',
    title: 'Deals',
    visible,
    locked: false,
    empty: deals.length === 0,
    emptyText: 'No deals yet.',
    summary: deals.length ? `${deals.length} ${deals.length === 1 ? 'deal' : 'deals'}` : '',
    items: recent(deals).map((deal) => ({
      id: deal.id,
      primary: deal.title || 'Untitled deal',
      secondary: [deal.status, deal.pipelineName].filter(Boolean).join(' · '),
    })),
  }
}

function taskWhen(task) {
  const at = getTaskDueTimestamp(task)
  return at == null ? 'No date' : formatTaskScheduledDate(at)
}

function taskCard(tasks, visible, loading = false) {
  const open = (tasks || []).filter((task) => !task.completed)
  const now = Date.now()
  const overdue = open.filter((task) => {
    const at = getTaskDueTimestamp(task)
    return at != null && at < now
  })
  const showLoading = !!loading && open.length === 0
  return {
    id: 'tasks',
    title: 'Follow-ups',
    visible,
    locked: false,
    loading: showLoading,
    loadingText: 'Loading follow-ups…',
    empty: !showLoading && open.length === 0,
    emptyText: 'No follow-ups scheduled.',
    summary: showLoading || open.length === 0
      ? ''
      : `${open.length} open${overdue.length ? ` · ${overdue.length} overdue` : ''}`,
    items: showLoading ? [] : recent(open).map((task) => ({
      id: task.id,
      primary: task.title || 'Untitled task',
      secondary: taskWhen(task),
    })),
  }
}

function documentCard({ id, title, rows, pending, labels, visible, emptyText }) {
  const list = rows || []
  const waiting = list.filter((row) => pending.has(row.status || 'draft'))
  return {
    id,
    title,
    visible,
    locked: false,
    empty: list.length === 0,
    emptyText,
    summary: list.length
      ? `${waiting.length} pending · ${list.length - waiting.length} finished`
      : '',
    items: recent(list).map((row) => ({
      id: row.id,
      primary: row.title || row.name || row.quoteNumber || title,
      secondary: labels[row.status] || row.status || 'Draft',
    })),
  }
}

function teamCard({ role, teamMembership, teams, pendingInvites, canAccessTeams }) {
  const team = (teams || []).find((item) => item.id === teamMembership?.teamId) || null
  const visible = role !== 'solo' || canAccessTeams
  if (!team) {
    return {
      id: 'team',
      title: 'Team',
      visible,
      locked: false,
      empty: true,
      emptyText: 'You are not on a team yet.',
      summary: '',
      items: [],
    }
  }
  const members = Array.isArray(team.members) ? team.members.length : 0
  const invites = Array.isArray(pendingInvites) ? pendingInvites.length : 0
  const items = [
    { id: 'role', primary: team.name || 'Team', secondary: role === 'admin' ? 'Owner / admin' : 'Member' },
  ]
  if (role === 'admin' && invites > 0) {
    items.push({ id: 'invites', primary: 'Pending invites', secondary: String(invites) })
  }
  return {
    id: 'team',
    title: 'Team',
    visible,
    locked: false,
    empty: false,
    emptyText: 'You are not on a team yet.',
    summary: `${members} ${members === 1 ? 'member' : 'members'}`,
    items,
  }
}

function activityCard(activities, visible) {
  const rows = activities || []
  return {
    id: 'activity',
    title: 'Team activity',
    visible,
    locked: false,
    empty: rows.length === 0,
    emptyText: 'No recent team activity.',
    summary: rows.length ? `${rows.length} recent` : '',
    items: rows.slice(0, 5).map((item, index) => ({
      id: item.id || `activity-${index}`,
      primary: item.summary || item.message || item.type || 'Activity',
      secondary: item.createdAt ? new Date(item.createdAt).toLocaleString() : '',
    })),
  }
}

export function buildDesktopNav({ signedIn, canAccess, teamMembership, canAccessTeams } = {}) {
  if (!signedIn) {
    return [
      { id: 'home', label: 'Home', visible: true },
      { id: 'map', label: 'Map', visible: true },
      { id: 'login', label: 'Sign in', visible: true },
    ]
  }
  const role = homeRole(teamMembership)
  return NAV_ITEMS.map((item) => {
    let visible = true
    if (item.feature === 'team') visible = role !== 'solo' || !!canAccessTeams
    else if (item.feature) visible = allow(canAccess, item.feature)
    return { id: item.id, label: item.label, visible }
  })
}

export function buildHomeDashboard({
  signedIn = false,
  billing = null,
  teamMembership = null,
  teams = [],
  pendingInvites = [],
  canAccessTeams = false,
  canAccess = () => true,
  lists = [],
  leads = [],
  leadStatuses,
  pipelines = [],
  quotes = [],
  reports = [],
  forms = [],
  tasks = [],
  tasksLoading = false,
  activities = [],
  billingLoading = false,
} = {}) {
  if (!signedIn) {
    return {
      role: 'signed-out',
      trialLocked: false,
      nav: buildDesktopNav({ signedIn: false }),
      quickActions: [
        { id: 'login', label: 'Sign in', visible: true },
        { id: 'map', label: 'Open the map', visible: true },
      ],
      cards: [],
    }
  }
  const role = homeRole(teamMembership)
  const trialLocked = billing?.source === 'expired_trial'
  const quotesOn = allow(canAccess, 'quotes')
  const reportsOn = allow(canAccess, 'reports')
  const formsOn = allow(canAccess, 'forms')
  const tasksOn = allow(canAccess, 'tasks')
  const listsOn = allow(canAccess, 'lists')
  const leadsOn = allow(canAccess, 'leads')
  const dealsOn = allow(canAccess, 'deals')
  const activityOn = !!teamMembership && allow(canAccess, 'activity')
  const cards = [
    planCard(billing, billingLoading),
    listCard(lists, listsOn),
    leadCard(leads, leadStatuses, pipelines, leadsOn),
    dealCard(pipelines, dealsOn),
    taskCard(tasks, tasksOn, tasksLoading),
    documentCard({
      id: 'quotes',
      title: 'Quotes',
      rows: quotes,
      pending: QUOTE_PENDING,
      labels: QUOTE_STATUS_LABELS,
      visible: quotesOn,
      emptyText: 'No quotes yet.',
    }),
    documentCard({
      id: 'reports',
      title: 'Reports',
      rows: reports,
      pending: REPORT_PENDING,
      labels: { draft: 'Draft', sent: 'Sent', viewed: 'Viewed' },
      visible: reportsOn,
      emptyText: 'No reports yet.',
    }),
    {
      id: 'forms',
      title: 'Forms',
      visible: formsOn,
      locked: false,
      empty: (forms || []).length === 0,
      emptyText: 'No forms yet.',
      summary: (forms || []).length ? `${forms.length} ${forms.length === 1 ? 'form' : 'forms'}` : '',
      items: recent(forms).map((form) => ({
        id: form.id,
        primary: form.name || form.title || 'Untitled form',
        secondary: '',
      })),
    },
    teamCard({ role, teamMembership, teams, pendingInvites, canAccessTeams }),
    activityCard(activities, activityOn),
  ]
  return {
    role,
    trialLocked,
    nav: buildDesktopNav({ signedIn: true, canAccess, teamMembership, canAccessTeams }),
    quickActions: [
      { id: 'map', label: 'Open the map', visible: true },
      { id: 'lists', label: 'New list', visible: listsOn },
      { id: 'quotes', label: 'New quote', visible: quotesOn },
    ],
    cards,
  }
}

export function visibleCards(model) {
  return (model?.cards || []).filter((card) => card.visible)
}

/**
 * Home must not call a stored endpoint until team membership is known.
 * A missing membership looks like a solo user, and that default was requesting
 * quotes, forms, and outreach templates a restricted member cannot read.
 */
export function homeRecordRequestFlags({
  teamContextReady = false,
  canAccess = () => false,
  teamId = null,
} = {}) {
  if (!teamContextReady) {
    return {
      quotes: false,
      reports: false,
      forms: false,
      tasks: false,
      activity: false,
      outreach: false,
    }
  }
  const allow = (feature) => canAccess(feature) === true
  return {
    quotes: allow('quotes'),
    reports: allow('reports'),
    forms: allow('forms'),
    tasks: allow('tasks'),
    activity: !!teamId && allow('activity'),
    outreach: allow('outreach'),
  }
}
