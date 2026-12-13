import { updatePhotoReportAtIndex } from './_lib/reportStore.js'
import { getLeadByIdIndexed } from './_lib/leadLookup.js'
import { publicReportPayload, recordReportView } from './_lib/publicReportPayload.js'
import { loadReportContext } from './_lib/publicReportAccess.js'
import { ensureReportPdf } from './_lib/ensureReportPdf.js'
import { safePdfFilename } from './_lib/buildReportPdf.js'
import { enforceIpRateLimit } from './_lib/rateLimit.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })

  if (await enforceIpRateLimit(req, res, { name: 'public-report', limit: 120, windowSec: 60 })) return

  try {
    const token = String(req.query.token || '').trim()
    if (!token) return sendJson(res, 400, { error: 'token is required' })

    const ctx = await loadReportContext(token)
    if (ctx.error) return sendJson(res, ctx.status, { error: ctx.error })

    const { invite, report, index, all } = ctx

    const download = req.query.download === '1'
    if (download) {
      if (invite.preview) {
        return sendJson(res, 403, { error: 'PDF download is disabled for preview links' })
      }

      const lead = await getLeadByIdIndexed(report.leadId)
      if (!lead) return sendJson(res, 404, { error: 'Lead not found' })

      const pdfBuf = await ensureReportPdf(report, index, all, lead, {
        message: invite.message || '',
      })
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `attachment; filename="${safePdfFilename(report.title)}"`)
      // Cached PDFs are cheap; allow short private caching on the client.
      res.setHeader('Cache-Control', 'private, max-age=60')
      return res.status(200).send(pdfBuf)
    }

    const lead = await getLeadByIdIndexed(report.leadId)

    const updatedReport = invite.preview
      ? report
      : await recordReportView(report, index, all, updatePhotoReportAtIndex)
    const payload = await publicReportPayload(updatedReport, invite, lead, token)

    return sendJson(res, 200, payload)
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('public-report error', err)
    return sendJson(res, 500, { error: 'Internal server error' })
  }
}

export const config = {
  maxDuration: 120,
  memory: 1024,
}
