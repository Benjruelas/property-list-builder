import { requireAuth } from './_lib/apiAuth.js'
import { resolveSenderBranding } from './_lib/senderBranding.js'
import { getAllQuoteTemplates } from './_lib/quoteStore.js'
import { getAllQuotes, mutateQuotes, getQuoteById } from './_lib/quoteStore.js'
import { isKvLockUnavailable, respondKvLockUnavailable } from './_lib/kvLockErrors.js'
import {
  computeQuoteTotals,
  computeQuoteProfitSummary,
  defaultValidUntil,
  normalizeQuoteStatus,
  validateQuoteInput,
} from './_lib/quoteMath.js'
import { paginateArray } from './_lib/pagination.js'
import { deleteQuoteInvitesForQuote } from './_lib/quoteInvites.js'
import { getLeadWithAccess } from './_lib/leadAccess.js'
import {
  canMutateLeadLinkedResource,
  filterVisibleLeadLinkedResources,
} from './_lib/leadLinkedAccess.js'
import { denyMemberFeature } from './_lib/memberFeatureGate.js'
import { getAllTeams } from './_lib/teams.js'
import { userHasTeamMembership } from './_lib/access.js'
import { stripDealAmounts, viewerCanSeeDealAmounts } from './_lib/dealAmountVisibility.js'

/**
 * Quote instances CRUD — team members with lead/deal access may view and mutate.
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
  const totals = computeQuoteTotals(lineItems, body.taxRate ?? existing?.taxRate ?? 0)
  const validDays = body.defaultValidDays ?? existing?.defaultValidDays ?? 30
  const profitSummary = computeQuoteProfitSummary(totals.lineItems)

  return {
    id: existing?.id || `quote_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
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
    taxRate: totals.taxRate,
    taxAmount: totals.taxAmount,
    total: totals.total,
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
    createdAt: existing?.createdAt || now,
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
      const all = await getAllQuotes()
      let quotes = await filterVisibleLeadLinkedResources(user, all)
      const team = userHasTeamMembership(await getAllTeams(), user.uid)
      if (!viewerCanSeeDealAmounts(team, user.uid)) {
        quotes = quotes.map(stripDealAmounts)
      }

      if (quoteId) {
        const q = quotes.find((x) => x.id === quoteId)
        if (!q) return res.status(404).json({ error: 'Quote not found' })
        return res.status(200).json({ quote: q })
      }

      if (dealId) {
        quotes = quotes.filter((q) => q.dealId === dealId)
      }

      quotes.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
      // Opt-in cursor pagination (?limit=&cursor=) — full array without limit.
      const page = paginateArray(quotes, req.query || {})
      if (page.paginated) {
        return res.status(200).json({ quotes: page.items, nextCursor: page.nextCursor })
      }
      return res.status(200).json({ quotes })
    }

    if (method === 'POST') {
      const { templateId, fromTemplate } = body
      let seed = body

      if (body.leadId) {
        const { lead } = await getLeadWithAccess(user, body.leadId)
        if (!lead) return res.status(404).json({ error: 'Lead not found' })
      }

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

      const invalid = validateQuoteInput(seed)
      if (invalid) return res.status(400).json({ error: invalid })

      const branding = await resolveSenderBranding(user)
      const quote = buildQuoteFromBody({ ...seed, createdByName: branding.senderName }, user)
      await mutateQuotes((current) => [...current, quote])
      return res.status(201).json({ quote })
    }

    if (method === 'PATCH') {
      const { quoteId } = body
      if (!quoteId) return res.status(400).json({ error: 'quoteId is required' })

      const { quote: existing } = await getQuoteById(quoteId)
      if (!existing || !(await canMutateLeadLinkedResource(user, existing))) {
        return res.status(404).json({ error: 'Quote not found' })
      }

      const lockedStatuses = new Set(['paid'])
      if (lockedStatuses.has(existing.status) && body.status === undefined) {
        return res.status(400).json({ error: 'Paid quotes cannot be edited' })
      }

      const invalid = validateQuoteInput(body, existing)
      if (invalid) return res.status(400).json({ error: invalid })

      const updated = buildQuoteFromBody(body, user, existing)

      if (body.status !== undefined) {
        updated.status = normalizeQuoteStatus(body.status)
      }

      if (body.markSent) {
        updated.status = updated.status === 'draft' ? 'sent' : updated.status
        updated.sentAt = new Date().toISOString()
      }

      await mutateQuotes((current) => {
        const idx = current.findIndex((row) => row.id === quoteId)
        if (idx === -1) return undefined
        const next = current.slice()
        next[idx] = updated
        return next
      })
      return res.status(200).json({ quote: updated })
    }

    if (method === 'DELETE') {
      const { quoteId } = body
      if (!quoteId) return res.status(400).json({ error: 'quoteId is required' })

      const { quote: existing } = await getQuoteById(quoteId)
      if (!existing || !(await canMutateLeadLinkedResource(user, existing))) {
        return res.status(404).json({ error: 'Quote not found' })
      }

      await mutateQuotes((current) => current.filter((row) => row.id !== quoteId))
      try {
        await deleteQuoteInvitesForQuote(quoteId)
      } catch {
        /* ignore */
      }
      return res.status(200).json({ message: 'Quote deleted' })
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    if (isKvLockUnavailable(err)) return respondKvLockUnavailable(res, err)
    console.error('quotes API error', err)
    return res.status(500).json({ error: 'Internal server error', message: err.message })
  }
}
