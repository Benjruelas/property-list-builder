import { requireAuth } from './_lib/apiAuth.js'
import {
  getAllPhotoReports,
  saveAllPhotoReports,
  getPhotoReportById,
  updatePhotoReportAtIndex,
  getAllReportTemplates,
} from './_lib/reportStore.js'
import { getLeadWithAccess, getVisibleLeads } from './_lib/leadAccess.js'
import { paginateArray } from './_lib/pagination.js'
import { presignedPhotosEnabled, createPresignedGetUrl } from './_lib/photoPresign.js'
import { resolveSenderBranding } from './_lib/senderBranding.js'
import { reportPdfContentChanged } from './_lib/reportPdfMeta.js'
import { deleteReportInvitesForReport } from './_lib/reportInvites.js'
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

function buildReportFromBody(body, user, existing = null) {
  const now = new Date().toISOString()
  const leadId = String(body.leadId ?? existing?.leadId ?? '').trim()
  if (!leadId && !existing) throw new Error('leadId is required')

  let sections = body.sections ?? existing?.sections ?? []
  if (!Array.isArray(sections)) sections = []
  sections = sections.map((s, i) => ({
    id: s.id || `sec_${Date.now()}_${i}`,
    subtitle: String(s.subtitle || '').slice(0, 200),
    description: String(s.description || '').slice(0, 4000),
    photoIds: Array.isArray(s.photoIds) ? s.photoIds : [],
    order: typeof s.order === 'number' ? s.order : i,
  })).sort((a, b) => a.order - b.order)

  return {
    id: existing?.id || `preport_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
    leadId: leadId || existing.leadId,
    title: String(body.title ?? existing?.title ?? 'Photo Report').trim().slice(0, 200),
    sections,
    templateId: body.templateId ?? existing?.templateId ?? null,
    status: existing?.status || 'draft',
    pdfKey: body.pdfKey !== undefined ? body.pdfKey : (existing?.pdfKey ?? null),
    publicToken: existing?.publicToken ?? null,
    ownerId: existing?.ownerId || user.uid,
    ownerEmail: existing?.ownerEmail || user.email,
    createdByName: existing?.createdByName || body.createdByName || '',
    createdByEmail: existing?.createdByEmail || body.createdByEmail || '',
    displaySenderUid: body.displaySenderUid !== undefined
      ? (String(body.displaySenderUid || '').trim() || null)
      : (existing?.displaySenderUid ?? null),
    lastSentByUid: existing?.lastSentByUid ?? null,
    lastSentByName: existing?.lastSentByName ?? null,
    lastSentByEmail: existing?.lastSentByEmail ?? null,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    sentAt: existing?.sentAt ?? null,
  }
}

let _s3
function s3() {
  if (_s3) return _s3
  _s3 = new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  })
  return _s3
}

async function canAccessReport(user, report) {
  if (report.ownerId === user.uid) return true
  const { lead } = await getLeadWithAccess(user, report.leadId)
  return !!lead
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()

  const user = await requireAuth(req, res)
  if (!user) return

  if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'DELETE') {
    const { requirePlanFeature } = await import('./_lib/billingStore.js')
    if (!(await requirePlanFeature(user, res, 'reports'))) return
  }

  try {
    if (req.method === 'GET') {
      const { reportId, leadId, pdfKey } = req.query || {}

      if (pdfKey) {
        const key = String(pdfKey)
        if (!key.startsWith('report-pdfs/')) return sendJson(res, 400, { error: 'Malformed key' })
        const all = await getAllPhotoReports()
        const report = all.find((r) => r.pdfKey === key)
        if (!report || !(await canAccessReport(user, report))) {
          return sendJson(res, 403, { error: 'Forbidden' })
        }
        // ?format=url → presigned R2 URL so the client downloads directly
        // instead of proxying PDF bytes through the function.
        if (req.query.format === 'url' && presignedPhotosEnabled()) {
          const url = await createPresignedGetUrl(key, 3600)
          return sendJson(res, 200, { url })
        }
        const r = await s3().send(new GetObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: key,
        }))
        const chunks = []
        for await (const c of r.Body) chunks.push(c)
        const body = Buffer.concat(chunks)
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader('Cache-Control', 'private, max-age=300')
        return res.status(200).send(body)
      }

      const visibleLeads = await getVisibleLeads(user)
      const visibleLeadIds = new Set(visibleLeads.map((l) => l.id))
      const all = await getAllPhotoReports()
      let reports = all.filter(
        (r) => r.ownerId === user.uid || visibleLeadIds.has(r.leadId)
      )

      if (reportId) {
        const r = reports.find((x) => x.id === reportId)
        if (!r) return sendJson(res, 404, { error: 'Report not found' })
        return sendJson(res, 200, { report: r })
      }

      if (leadId) {
        reports = reports.filter((r) => r.leadId === leadId)
      }

      reports.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
      // Opt-in cursor pagination (?limit=&cursor=) — full array without limit.
      const page = paginateArray(reports, req.query || {})
      if (page.paginated) {
        return sendJson(res, 200, { reports: page.items, nextCursor: page.nextCursor })
      }
      return sendJson(res, 200, { reports })
    }

    const body = req.body || {}

    if (req.method === 'POST') {
      const { lead } = await getLeadWithAccess(user, body.leadId)
      if (!lead) return sendJson(res, 404, { error: 'Lead not found' })

      let seed = body
      const templateId = body.templateId || body.fromTemplate
      if (templateId) {
        const templates = await getAllReportTemplates()
        const tpl = templates.find((t) => t.id === templateId)
        if (tpl && tpl.ownerId === user.uid) {
          const freshSections = (tpl.sections || []).map((s, i) => ({
            ...s,
            id: `sec_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
            photoIds: [],
            order: i,
          }))
          seed = {
            ...body,
            title: body.title || tpl.title || tpl.name,
            sections: body.sections || freshSections,
            templateId: tpl.id,
          }
        }
      }

      let report
      try {
        const branding = await resolveSenderBranding(user)
        report = buildReportFromBody({
          ...seed,
          createdByName: branding.senderName,
          createdByEmail: user.email || branding.senderEmail || '',
        }, user)
      } catch (e) {
        return sendJson(res, 400, { error: e.message })
      }

      const all = await getAllPhotoReports()
      all.push(report)
      await saveAllPhotoReports(all)
      return sendJson(res, 201, { report })
    }

    if (req.method === 'PATCH') {
      const { reportId } = body
      if (!reportId) return sendJson(res, 400, { error: 'reportId is required' })

      const { report, index, all } = await getPhotoReportById(reportId)
      if (!report || !(await canAccessReport(user, report))) {
        return sendJson(res, 404, { error: 'Report not found' })
      }
      if (report.ownerId !== user.uid) {
        return sendJson(res, 403, { error: 'Only the report owner can edit' })
      }

      let updated
      try {
        updated = buildReportFromBody(body, user, report)
      } catch (e) {
        return sendJson(res, 400, { error: e.message })
      }

      // Drop cached PDF when content changes so the next download matches the HTML page.
      if (reportPdfContentChanged(report, updated)) {
        updated = { ...updated, pdfKey: null }
      }

      await updatePhotoReportAtIndex(all, index, updated)
      return sendJson(res, 200, { report: updated })
    }

    if (req.method === 'DELETE') {
      const { reportId } = body
      if (!reportId) return sendJson(res, 400, { error: 'reportId is required' })

      const { report, index, all } = await getPhotoReportById(reportId)
      if (!report || report.ownerId !== user.uid) {
        return sendJson(res, 404, { error: 'Report not found' })
      }

      const next = all.filter((_, i) => i !== index)
      await saveAllPhotoReports(next)
      await deleteReportInvitesForReport(report.id)
      return sendJson(res, 200, { message: 'Deleted' })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('photo-reports error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
