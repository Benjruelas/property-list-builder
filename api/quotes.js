import { requireAuth } from './_lib/apiAuth.js'
import { resolveSenderBranding } from './_lib/senderBranding.js'
import { getAllQuoteTemplates } from './_lib/quoteStore.js'
import { getAllQuotes, mutateQuotes } from './_lib/quoteStore.js'
import {
  computeQuoteTotals,
  computeQuoteProfitSummary,
  defaultValidUntil,
  normalizeQuoteStatus,
  validateQuoteInput,
} from './_lib/quoteMath.js'
import { paginateArray } from './_lib/pagination.js'
import { deleteQuoteInvitesForQuote } from './_lib/quoteInvites.js'
import { quoteLeadLinkError } from './_lib/quoteLeadLink.js'
import { denyMemberFeature } from './_lib/memberFeatureGate.js'
import { applyOwnerCommercialEdit, quoteValidUntilExpired } from './_lib/quoteAcceptance.js'
import { DEFAULT_BUSINESS_TIMEZONE } from './_lib/businessProfile.js'
import { quoteVisibleToUser } from './_lib/quoteVisibility.js'
import { getAllTeams } from './_lib/teams.js'
import { userHasTeamMembership } from './_lib/access.js'
import { stripDealAmounts, viewerCanSeeDealAmounts } from './_lib/dealAmountVisibility.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

async function rejectForeignLead(user, res, leadId) {
  if (!leadId) return false
  const { getLeadWithAccess } = await import('./_lib/leadAccess.js')
  const found = await getLeadWithAccess(user, leadId)
  const error = quoteLeadLinkError(found)
  if (!error) return false
  sendJson(res, 404, { error })
  return true
}

/**
 * Quote instances CRUD — owner-only v1.
 */

function buildQuoteFromBody(body, user, existing = null) {
  const now = new Date().toISOString()
  let lineItems = body.lineItems ?? existing?.lineItems ?? []
  if (body.globalMarkupPercent !== undefined && body.globalMarkupPercent !== null) {
    const rate = Math.max(0, parseFloat(body.globalMarkupPercent) || 0)
    lineItems = (lineItems || []).map((item) =>
      item?.priceOverridden ? item : { ...item, markupPercent: rate }
    )
  }
  const discountAmount = body.discountAmount ?? existing?.discountAmount ?? 0
  const discountPercent = body.discountPercent ?? existing?.discountPercent ?? 0
  const totals = computeQuoteTotals(lineItems, body.taxRate ?? existing?.taxRate ?? 0, {
    discountAmount,
    discountPercent,
  })
  const validDays = body.defaultValidDays ?? existing?.defaultValidDays ?? 30
  const profitSummary = computeQuoteProfitSummary(totals.lineItems)
  const id = existing?.id || `quote_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
  const createdAt = existing?.createdAt || now

  return {
    id,
    templateId: body.templateId ?? existing?.templateId ?? null,
    title: String(body.title ?? existing?.title ?? 'Quote').trim().slice(0, 200),
    clientName: String(body.clientName ?? existing?.clientName ?? '').trim().slice(0, 200),
    clientEmail: String(body.clientEmail ?? existing?.clientEmail ?? '').trim().toLowerCase().slice(0, 200),
    clientPhone: String(body.clientPhone ?? existing?.clientPhone ?? '').trim().slice(0, 40),
    lineItems: totals.lineItems,
    globalMarkupPercent: body.globalMarkupPercent ?? existing?.globalMarkupPercent ?? null,
    terms: String(body.terms ?? existing?.terms ?? '').slice(0, 8000),
    notes: String(body.notes ?? existing?.notes ?? '').slice(0, 4000),
    subtotal: totals.subtotal,
    discountAmount: parseFloat(discountAmount) || 0,
    discountPercent: parseFloat(discountPercent) || 0,
    discount: totals.discount,
    taxRate: totals.taxRate,
    taxAmount: totals.taxAmount,
    total: totals.total,
    insuranceJob: body.insuranceJob !== undefined ? !!body.insuranceJob : !!existing?.insuranceJob,
    quoteNumber: existing?.quoteNumber || `Q-${createdAt.slice(0, 10).replace(/-/g, '')}-${id.replace(/\W/g, '').slice(-6).toUpperCase()}`,
    issueDate: existing?.issueDate || createdAt.slice(0, 10),
    revision: existing?.revision || 1,
    revisionNotice: existing?.revisionNotice || '',
    acceptedSnapshot: existing?.acceptedSnapshot ?? null,
    acceptance: existing?.acceptance ?? null,
    acceptanceHistory: existing?.acceptanceHistory ?? [],
    profitSummary,
    validUntil: body.validUntil ?? existing?.validUntil ?? defaultValidUntil(validDays),
    status: existing?.status || 'draft',
    leadId: body.leadId ?? existing?.leadId ?? null,
    dealId: body.dealId ?? existing?.dealId ?? null,
    pipelineId: body.pipelineId ?? existing?.pipelineId ?? null,
    paymentLineItemId: body.paymentLineItemId ?? existing?.paymentLineItemId ?? null,
    paymentEnabled: body.paymentEnabled !== undefined ? !!body.paymentEnabled : (existing?.paymentEnabled ?? false),
    ownerId: existing?.ownerId || user.uid,
    ownerEmail: existing?.ownerEmail || user.email,
    createdByName: existing?.createdByName || body.createdByName || '',
    clientResponse: existing?.clientResponse ?? null,
    viewTracking: existing?.viewTracking ?? null,
    acceptedLineIds: existing?.acceptedLineIds ?? null,
    acceptedSubtotal: existing?.acceptedSubtotal ?? null,
    acceptedTax: existing?.acceptedTax ?? null,
    acceptedTotal: existing?.acceptedTotal ?? null,
    paidAt: existing?.paidAt ?? null,
    stripePaymentIntentId: existing?.stripePaymentIntentId ?? null,
    stripeSessionId: existing?.stripeSessionId ?? null,
    createdAt,
    updatedAt: now,
    sentAt: existing?.sentAt ?? null,
    publicToken: existing?.publicToken ?? null,
    lastSentByUid: existing?.lastSentByUid ?? null,
    lastSentByName: existing?.lastSentByName ?? null,
    lastSentByEmail: existing?.lastSentByEmail ?? null,
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()

  const user = await requireAuth(req, res)
  if (!user) return
  if (await denyMemberFeature(user, res, 'quotes')) return

  const { method, body = {} } = req

  if (method === 'POST' || method === 'PATCH' || method === 'DELETE') {
    const { requirePlanFeature } = await import('./_lib/billingStore.js')
    if (!(await requirePlanFeature(user, res, 'quotes'))) return
  }

  try {
    if (method === 'GET') {
      const { quoteId, dealId } = req.query || {}
      const { getVisibleLeads } = await import('./_lib/leadAccess.js')
      const [all, visibleLeads] = await Promise.all([getAllQuotes(), getVisibleLeads(user)])
      const visibleLeadIds = new Set(visibleLeads.map((lead) => lead.id))
      let quotes = all.filter((q) => quoteVisibleToUser(q, user, visibleLeadIds))
      const team = userHasTeamMembership(await getAllTeams(), user.uid)
      if (!viewerCanSeeDealAmounts(team, user.uid)) {
        quotes = quotes.map(stripDealAmounts)
      }

      if (quoteId) {
        const q = quotes.find((x) => x.id === quoteId)
        if (!q) return sendJson(res, 404, { error: 'Quote not found' })
        return sendJson(res, 200, { quote: q })
      }

      if (dealId) {
        quotes = quotes.filter((q) => q.dealId === dealId)
      }

      quotes.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
      // Opt-in cursor pagination (?limit=&cursor=) — full array without limit.
      const page = paginateArray(quotes, req.query || {})
      if (page.paginated) {
        return sendJson(res, 200, { quotes: page.items, nextCursor: page.nextCursor })
      }
      return sendJson(res, 200, { quotes })
    }

    if (method === 'POST') {
      const { templateId, fromTemplate } = body
      let seed = body

      if (templateId || fromTemplate) {
        const templates = await getAllQuoteTemplates()
        const tpl = templates.find((t) => t.id === (templateId || fromTemplate))
        if (tpl && tpl.ownerId === user.uid) {
          seed = {
            ...body,
            title: body.title || tpl.title || tpl.name,
            lineItems: body.lineItems || tpl.lineItems,
            terms: body.terms ?? tpl.terms,
            notes: body.notes ?? tpl.notes,
            taxRate: body.taxRate ?? tpl.taxRate ?? 0,
            templateId: tpl.id,
            validUntil: body.validUntil || defaultValidUntil(tpl.defaultValidDays || 30),
          }
        }
      }

      if (await rejectForeignLead(user, res, seed.leadId || body.leadId)) return

      const invalid = validateQuoteInput(seed)
      if (invalid) return sendJson(res, 400, { error: invalid })
      if (quoteValidUntilExpired(seed.validUntil, DEFAULT_BUSINESS_TIMEZONE)) {
        return sendJson(res, 400, { error: 'Valid until date is in the past' })
      }

      const branding = await resolveSenderBranding(user)
      const quote = buildQuoteFromBody({ ...seed, createdByName: branding.senderName }, user)
      const saved = await mutateQuotes((fresh) => {
        if (fresh.some((row) => row.id === quote.id)) return fresh
        return [...fresh, quote]
      })
      if (!saved.some((row) => row.id === quote.id)) {
        return sendJson(res, 500, { error: 'Quote was not saved' })
      }
      return sendJson(res, 201, { quote })
    }

    if (method === 'PATCH') {
      const { quoteId } = body
      if (!quoteId) return sendJson(res, 400, { error: 'quoteId is required' })

      if (body.leadId !== undefined && await rejectForeignLead(user, res, body.leadId)) return

      let missing = false
      let rejected = null
      let updated = null
      const saved = await mutateQuotes((fresh) => {
        const idx = fresh.findIndex((row) => row.id === quoteId && row.ownerId === user.uid)
        if (idx === -1) {
          missing = true
          return undefined
        }
        const existing = fresh[idx]
        const invalid = validateQuoteInput(body, existing)
        if (invalid) {
          rejected = invalid
          return undefined
        }
        if (quoteValidUntilExpired(body.validUntil, DEFAULT_BUSINESS_TIMEZONE)) {
          rejected = 'Valid until date is in the past'
          return undefined
        }
        const edited = applyOwnerCommercialEdit(existing, buildQuoteFromBody(body, user, existing), body)
        if (edited.error) {
          rejected = edited.error
          return undefined
        }
        const nextQuote = edited.quote
        if (body.status !== undefined) {
          nextQuote.status = normalizeQuoteStatus(body.status)
        }
        if (body.markSent) {
          nextQuote.status = nextQuote.status === 'draft' ? 'sent' : nextQuote.status
          nextQuote.sentAt = new Date().toISOString()
        }
        updated = nextQuote
        const next = fresh.slice()
        next[idx] = nextQuote
        return next
      })
      if (missing || !saved.some((row) => row.id === quoteId)) {
        return sendJson(res, 404, { error: 'Quote not found' })
      }
      if (rejected) return sendJson(res, 400, { error: rejected })
      return sendJson(res, 200, { quote: updated })
    }

    if (method === 'DELETE') {
      const { quoteId } = body
      if (!quoteId) return sendJson(res, 400, { error: 'quoteId is required' })

      let missing = false
      await mutateQuotes((fresh) => {
        const idx = fresh.findIndex((row) => row.id === quoteId && row.ownerId === user.uid)
        if (idx === -1) {
          missing = true
          return undefined
        }
        const next = fresh.slice()
        next.splice(idx, 1)
        return next
      })
      if (missing) return sendJson(res, 404, { error: 'Quote not found' })
      try {
        await deleteQuoteInvitesForQuote(quoteId)
      } catch {
        /* ignore */
      }
      return sendJson(res, 200, { message: 'Quote deleted' })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('quotes API error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
