import { createHash } from 'crypto'
import { CONSENT_VERSION, ESIGN_DISCLOSURE } from '../../shared/complianceNotices.js'
import { DEFAULT_BUSINESS_TIMEZONE } from './businessProfile.js'
import { computeQuoteTotals, publicQuoteLineItem } from './quoteMath.js'

export function sha256Text(text) {
  return createHash('sha256').update(String(text || '')).digest('hex')
}

export function sha256Json(value) {
  return sha256Text(JSON.stringify(value))
}

export const CONSENT_TEXT_HASH = sha256Text(ESIGN_DISCLOSURE)

export function calendarDayInZone(date, timeZone = DEFAULT_BUSINESS_TIMEZONE) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || DEFAULT_BUSINESS_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date)
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_BUSINESS_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date)
  }
}

/** True when validUntil's calendar day is before today in the business timezone. */
export function quoteValidUntilExpired(validUntil, timeZone = DEFAULT_BUSINESS_TIMEZONE, now = new Date()) {
  const day = String(validUntil || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  return calendarDayInZone(now, timeZone) > day
}

export function normalizeSignerName(name) {
  const s = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 120)
  if (s.length < 3 || !s.includes(' ')) return null
  if (!/^[\p{L}][\p{L}\p{M}.'’ -]{1,118}$/u.test(s)) return null
  return s
}

export function requestClientMeta(req) {
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim()
  const ip = (forwarded || req?.socket?.remoteAddress || '').slice(0, 64)
  const userAgent = String(req?.headers?.['user-agent'] || '').slice(0, 300)
  return { ip, userAgent }
}

/**
 * Client may only affirm consent. The stored timestamp, version, and text
 * hash always come from the server.
 */
export function serverAcceptanceConsent(consent) {
  if (!consent || typeof consent !== 'object') return null
  const affirmed = consent.accepted === true
    || (typeof consent.acceptedAt === 'string' && consent.acceptedAt.trim() && typeof consent.version === 'string' && consent.version.trim())
  if (!affirmed) return null
  return {
    acceptedAt: new Date().toISOString(),
    version: CONSENT_VERSION,
    textHash: CONSENT_TEXT_HASH,
  }
}

export function buildAcceptedSnapshot(quote, { selectedOptionalIds = [] } = {}) {
  const totals = computeQuoteTotals(quote.lineItems || [], quote.taxRate || 0, {
    selectedOptionalIds,
    discountAmount: quote.discountAmount,
    discountPercent: quote.discountPercent,
  })
  const lines = (totals.lineItems || [])
    .map(publicQuoteLineItem)
    .filter(Boolean)
  const snapshot = {
    quoteNumber: quote.quoteNumber || '',
    issueDate: quote.issueDate || '',
    title: quote.title || '',
    terms: quote.terms || '',
    warranty: quote.warranty || '',
    paymentTerms: quote.paymentTerms || '',
    depositTerms: quote.depositTerms || '',
    validUntil: quote.validUntil || '',
    taxRate: totals.taxRate,
    discount: totals.discount,
    discountAmount: quote.discountAmount || 0,
    discountPercent: quote.discountPercent || 0,
    subtotal: totals.subtotal,
    taxAmount: totals.taxAmount,
    total: totals.total,
    selectedOptionalIds: [...selectedOptionalIds],
    lineItems: lines,
    insuranceJob: !!quote.insuranceJob,
  }
  return { ...snapshot, hash: sha256Json(snapshot) }
}

export function buildAcceptanceRecord({ signerName, consent, meta, snapshot }) {
  return {
    signerName,
    acceptedAt: consent.acceptedAt,
    consentVersion: consent.version,
    consentTextHash: consent.textHash,
    ip: meta.ip || '',
    userAgent: meta.userAgent || '',
    snapshotHash: snapshot.hash,
  }
}

export function acceptanceStamp(acceptance) {
  if (!acceptance?.signerName || !acceptance?.acceptedAt) return ''
  const day = String(acceptance.acceptedAt).slice(0, 10)
  return `Accepted by ${acceptance.signerName} on ${day}`
}

const COMMERCIAL_KEYS = ['lineItems', 'taxRate', 'terms', 'discountAmount', 'discountPercent', 'validUntil', 'insuranceJob']

export function commercialFieldsInBody(body) {
  if (!body || typeof body !== 'object') return false
  return COMMERCIAL_KEYS.some((key) => body[key] !== undefined)
}

/**
 * An edit of an accepted quote keeps the accepted snapshot and opens a new
 * revision that the client must accept again. Paid quotes stay locked.
 * A change-request goes back to sent when the contractor edits commercial fields.
 */
export function applyOwnerCommercialEdit(existing, next, body) {
  const status = existing?.status
  const commercial = commercialFieldsInBody(body)
  if (!commercial) return { quote: next }
  if (status === 'paid') {
    return { error: 'Paid quotes cannot be edited' }
  }
  if (status === 'accepted') {
    const history = Array.isArray(existing.acceptanceHistory) ? existing.acceptanceHistory.slice() : []
    if (existing.acceptance) history.push(existing.acceptance)
    return {
      quote: {
        ...next,
        status: 'sent',
        revision: (existing.revision || 1) + 1,
        revisionNotice: 'Updated quote',
        acceptedSnapshot: existing.acceptedSnapshot || null,
        acceptanceHistory: history,
        acceptance: null,
        clientResponse: null,
        acceptedLineIds: null,
        acceptedSubtotal: null,
        acceptedTax: null,
        acceptedTotal: null,
      },
    }
  }
  if (status === 'change_requested') {
    return {
      quote: {
        ...next,
        status: 'sent',
        revision: (existing.revision || 1) + 1,
        revisionNotice: 'Updated quote',
        clientResponse: null,
      },
    }
  }
  return { quote: next }
}

/** Public page and PDF use the immutable snapshot while the quote stays accepted or paid. */
export function quoteForClientRender(quote) {
  const locked = quote?.status === 'accepted' || quote?.status === 'paid'
  const snap = quote?.acceptedSnapshot
  if (!locked || !snap) return quote
  return {
    ...quote,
    title: snap.title || quote.title,
    terms: snap.terms ?? quote.terms,
    validUntil: snap.validUntil ?? quote.validUntil,
    taxRate: snap.taxRate ?? quote.taxRate,
    lineItems: snap.lineItems || quote.lineItems,
    subtotal: snap.subtotal,
    taxAmount: snap.taxAmount,
    total: snap.total,
    discount: snap.discount,
    discountAmount: snap.discountAmount,
    discountPercent: snap.discountPercent,
    acceptedSubtotal: snap.subtotal,
    acceptedTax: snap.taxAmount,
    acceptedTotal: snap.total,
    acceptedLineIds: snap.lineItems?.map((l) => l.id) || quote.acceptedLineIds,
  }
}
