/**
 * Photo report CRUD client.
 */

import { getApiBase, isNativeApp } from './apiBase'
import { buildReportPublicUrl as buildReportPublicUrlFromToken, parseReportTokenFromPublicUrl } from './publicLinks'

/** Date shown on lead-detail report rows, based on status. */
export function getReportListDate(report) {
  if (!report) return null
  const status = report.status || 'draft'
  if (status === 'viewed') {
    return report.viewTracking?.lastViewedAt
      || report.sentAt
      || report.createdAt
      || report.updatedAt
      || null
  }
  if (status === 'sent') {
    return report.sentAt
      || report.createdAt
      || report.updatedAt
      || null
  }
  return report.createdAt
    || report.updatedAt
    || null
}

export async function fetchPhotoReports(getToken, { leadId, reportId } = {}) {
  const token = await getToken?.()
  if (!token) return []
  const params = new URLSearchParams()
  if (leadId) params.set('leadId', leadId)
  if (reportId) params.set('reportId', reportId)
  const qs = params.toString()
  const res = await fetch(`${getApiBase()}/photo-reports${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Failed to load reports')
  }
  const data = await res.json()
  if (reportId) return data.report
  return data.reports || []
}

/** @type {Map<string, object[]>} */
const leadReportsListCache = new Map()

/** @type {Map<string, Promise<object[]>>} */
const leadReportsInflight = new Map()

export function peekCachedLeadReports(leadId) {
  if (!leadId) return undefined
  if (!leadReportsListCache.has(leadId)) return undefined
  return leadReportsListCache.get(leadId)
}

export function invalidateCachedLeadReports(leadId) {
  if (!leadId) return
  leadReportsListCache.delete(leadId)
  leadReportsInflight.delete(leadId)
}

/** Merge a saved report into the lead cache when present; returns whether cache was updated. */
export function upsertCachedLeadReport(leadId, report) {
  if (!leadId || !report?.id) return false
  if (!leadReportsListCache.has(leadId)) return false
  const prev = leadReportsListCache.get(leadId)
  const list = Array.isArray(prev) ? prev : []
  const idx = list.findIndex((r) => r.id === report.id)
  const next = idx >= 0
    ? list.map((r, i) => (i === idx ? report : r))
    : [report, ...list]
  leadReportsListCache.set(leadId, next)
  return true
}

export function isLeadReportsFetchInflight(leadId) {
  return !!leadId && leadReportsInflight.has(leadId)
}

/** Fetch reports for a lead once; reuse in-memory cache across LeadDetails remounts. */
export async function fetchLeadPhotoReports(getToken, leadId) {
  if (!leadId) return []
  const cached = peekCachedLeadReports(leadId)
  if (cached !== undefined) return cached

  const pending = leadReportsInflight.get(leadId)
  if (pending) return pending

  const request = fetchPhotoReports(getToken, { leadId })
    .then((list) => {
      const normalized = Array.isArray(list) ? list : []
      leadReportsListCache.set(leadId, normalized)
      leadReportsInflight.delete(leadId)
      return normalized
    })
    .catch((err) => {
      leadReportsInflight.delete(leadId)
      throw err
    })

  leadReportsInflight.set(leadId, request)
  return request
}

export async function createPhotoReport(getToken, body) {
  const token = await getToken()
  if (!token) throw new Error('Sign in required')
  const res = await fetch(`${getApiBase()}/photo-reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Create failed')
  }
  const data = await res.json()
  return data.report
}

export async function updatePhotoReport(getToken, reportId, updates) {
  const token = await getToken()
  if (!token) throw new Error('Sign in required')
  const res = await fetch(`${getApiBase()}/photo-reports`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ reportId, ...updates }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Update failed')
  }
  const data = await res.json()
  return data.report
}

export async function deletePhotoReport(getToken, reportId) {
  const token = await getToken()
  if (!token) throw new Error('Sign in required')
  const res = await fetch(`${getApiBase()}/photo-reports`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ reportId }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Delete failed')
  }
}

export async function generatePhotoReportPdf(getToken, reportId) {
  const token = await getToken()
  if (!token) throw new Error('Sign in required')
  const res = await fetch(`${getApiBase()}/photo-reports-generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ reportId }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'PDF generation failed')
  }
  return res.json()
}

export async function sendPhotoReportEmail(getToken, payload) {
  const token = await getToken()
  if (!token) throw new Error('Sign in required')
  const res = await fetch(`${getApiBase()}/photo-reports-send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Send failed')
  }
  return res.json()
}

export function buildReportPublicUrl(token) {
  return buildReportPublicUrlFromToken(token)
}

/** Rebuild a share URL on the public web origin (never capacitor:// or localhost). */
export function resolveReportShareUrl({ publicUrl, token } = {}) {
  const resolved = parseReportTokenFromPublicUrl(publicUrl) || String(token || '').trim()
  return resolved ? buildReportPublicUrlFromToken(resolved) : ''
}

/** On native, view the client report in-app instead of SFSafari (production splash). */
export function nativeReportViewToken(publicUrl) {
  if (!isNativeApp()) return ''
  return parseReportTokenFromPublicUrl(publicUrl)
}

/** Mint or reuse the permanent client share URL for a report. */
export async function ensureReportShareLink(getToken, reportId, preferToken) {
  if (!reportId) throw new Error('Report is missing')
  const res = await sendPhotoReportEmail(getToken, {
    reportId,
    generateOnly: true,
    token: preferToken || undefined,
  })
  const link = resolveReportShareUrl(res)
  if (!link) throw new Error('Could not create report link')
  return link
}

export async function fetchPublicReport(token) {
  const res = await fetch(`${getApiBase()}/public-report?token=${encodeURIComponent(token)}`)
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Report not found')
  }
  return res.json()
}

export function reportPdfDownloadUrl(pdfKey, getToken) {
  return getToken().then((token) => {
    if (!token) throw new Error('Sign in required')
    return `${getApiBase()}/photo-reports?pdfKey=${encodeURIComponent(pdfKey)}`
  })
}

export function newReportSection(order = 0) {
  return {
    id: `sec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    subtitle: '',
    description: '',
    photoIds: [],
    order,
  }
}

/** Default layout seed for first report template (mirrors DEFAULT_QUOTE_TEMPLATE pattern). */
export const DEFAULT_REPORT_TEMPLATE = {
  name: 'Roof Inspection Report',
  title: 'Property Photo Report',
  sections: [
    {
      ...newReportSection(0),
      subtitle: 'Overview',
      description: 'General property overview and context.',
    },
    {
      ...newReportSection(1),
      subtitle: 'Roof Condition',
      description: 'Photos documenting roof condition and any visible damage.',
    },
    {
      ...newReportSection(2),
      subtitle: 'Additional Notes',
      description: 'Supplemental photos and observations.',
    },
  ],
}

// --- Report layout templates ---

export async function fetchReportTemplates(getToken) {
  const token = await getToken?.()
  if (!token) return []
  const res = await fetch(`${getApiBase()}/report-templates`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Failed to fetch report templates')
  }
  const data = await res.json()
  return data.templates || []
}

export async function createReportTemplate(getToken, payload) {
  const token = await getToken()
  if (!token) throw new Error('Sign in required')
  const res = await fetch(`${getApiBase()}/report-templates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Failed to create template')
  }
  const data = await res.json()
  return data.template
}

export async function updateReportTemplate(getToken, templateId, updates) {
  const token = await getToken()
  if (!token) throw new Error('Sign in required')
  const res = await fetch(`${getApiBase()}/report-templates`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ templateId, ...updates }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Failed to update template')
  }
  const data = await res.json()
  return data.template
}

export async function deleteReportTemplate(getToken, templateId) {
  const token = await getToken()
  if (!token) throw new Error('Sign in required')
  const res = await fetch(`${getApiBase()}/report-templates`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ templateId }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Failed to delete template')
  }
}

/** Clone template sections for a new report (fresh ids, empty photoIds). */
export function sectionsFromTemplate(template) {
  if (!template?.sections?.length) return [newReportSection(0)]
  return template.sections.map((s, i) => ({
    id: `sec_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
    subtitle: s.subtitle || '',
    description: s.description || '',
    photoIds: [],
    order: i,
  }))
}
