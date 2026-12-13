/**
 * Crawler HTML for /q/:token and /r/:token.
 * Title is the business name only. No client name, email, phone, or address.
 */
import { findQuoteInviteByToken } from './_lib/quoteInvites.js'
import { findReportInviteByToken } from './_lib/reportInvites.js'
import { getAllQuotes } from './_lib/quoteStore.js'
import { getPhotoReportById } from './_lib/reportStore.js'
import { resolvePublicDocumentBranding } from './_lib/senderBranding.js'
import { sendJson } from './_lib/sendJson.js'

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function page({ title, description, url }) {
  const t = escapeHtml(title)
  const d = escapeHtml(description)
  const u = escapeHtml(url)
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${t}</title>
  <meta name="description" content="${d}" />
  <meta property="og:title" content="${t}" />
  <meta property="og:description" content="${d}" />
  <meta property="og:url" content="${u}" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="${t}" />
  <meta name="twitter:description" content="${d}" />
</head>
<body><p>${t}</p></body>
</html>`
}

export default async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'")
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })

  const kind = req.query?.kind === 'report' ? 'report' : 'quote'
  const token = String(req.query?.token || '').trim()
  const proto = req.headers['x-forwarded-proto'] || 'https'
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'knockscout.app'
  const url = `${proto}://${host}/${kind === 'report' ? 'r' : 'q'}/${encodeURIComponent(token)}`

  let business = 'KnockScout'
  try {
    if (kind === 'quote') {
      const found = await findQuoteInviteByToken(token)
      if (found?.invite && !found.error) {
        const all = await getAllQuotes()
        const quote = all.find((row) => row.id === found.invite.quoteId)
        const branding = quote
          ? await resolvePublicDocumentBranding({
            ownerId: quote.ownerId,
            ownerEmail: quote.ownerEmail || '',
            invite: found.invite,
            document: quote,
          })
          : null
        business = branding?.business?.legalName || branding?.businessName || business
      }
    } else {
      const found = await findReportInviteByToken(token)
      if (found?.invite && !found.error) {
        const loaded = await getPhotoReportById(found.invite.reportId)
        const report = loaded?.report
        const branding = report
          ? await resolvePublicDocumentBranding({
            ownerId: report.ownerId,
            ownerEmail: report.ownerEmail || '',
            invite: found.invite,
            document: report,
          })
          : null
        business = branding?.business?.legalName || branding?.businessName || business
      }
    }
  } catch {
    business = 'KnockScout'
  }

  const title = kind === 'report' ? `Report from ${business}` : `Estimate from ${business}`
  const description = kind === 'report'
    ? 'A photo report shared with you on KnockScout.'
    : 'An estimate shared with you on KnockScout.'
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  return res.status(200).send(page({ title, description, url }))
}
