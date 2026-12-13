import { requireAuth } from './_lib/apiAuth.js'
import { getQuoteById } from './_lib/quoteStore.js'
import { getPhotoReportById } from './_lib/reportStore.js'
import { getLeadWithAccess } from './_lib/leadAccess.js'
import { mintQuotePreviewToken, mintReportPreviewToken } from './_lib/previewToken.js'
import { buildQuotePublicUrl, buildReportPublicUrl, resolvePublicAppOrigin } from './_lib/publicLinks.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

async function getOrCreateQuotePreviewUrl(user, quoteId, origin) {
  const { quote } = await getQuoteById(quoteId)
  if (!quote || quote.ownerId !== user.uid) {
    return { error: 'Quote not found', status: 404 }
  }

  const token = mintQuotePreviewToken(quote.id)
  return {
    publicUrl: buildQuotePublicUrl(origin, token),
  }
}

async function getOrCreateReportPreviewUrl(user, reportId, origin) {
  const { report } = await getPhotoReportById(reportId)
  if (!report) {
    return { error: 'Report not found', status: 404 }
  }
  if (report.ownerId !== user.uid) {
    const { lead } = await getLeadWithAccess(user, report.leadId)
    if (!lead) return { error: 'Report not found', status: 404 }
  }

  const token = mintReportPreviewToken(report.id)
  return {
    publicUrl: buildReportPublicUrl(origin, token),
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })

  const user = await requireAuth(req, res)
  if (!user) return

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
    const type = String(body.type || '').trim()
    const id = String(body.id || '').trim()
    if (!type || !id) return sendJson(res, 400, { error: 'type and id are required' })

    const origin = resolvePublicAppOrigin(req)
    let result
    if (type === 'quote') {
      result = await getOrCreateQuotePreviewUrl(user, id, origin)
    } else if (type === 'report') {
      result = await getOrCreateReportPreviewUrl(user, id, origin)
    } else {
      return sendJson(res, 400, { error: 'type must be quote or report' })
    }

    if (result.error) {
      return sendJson(res, result.status || 400, { error: result.error })
    }

    return sendJson(res, 200, { publicUrl: result.publicUrl })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('client-preview-link error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
