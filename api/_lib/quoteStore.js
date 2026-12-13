/**
 * KV storage for quote templates and quote instances.
 */

import { readLocalDevArray, writeLocalDevArray } from './localDevPersistence.js'
import { kv, kvAvailable } from './kvBootstrap.js'
import { withKvLock } from './kvLock.js'

const QUOTES_LOCK_KEY = 'lock:user_quotes'
const TERMINAL_QUOTE_STATUSES = new Set(['accepted', 'declined', 'paid'])

export const TEMPLATES_KV_KEY = 'quote_templates'
export const QUOTES_KV_KEY = 'user_quotes'

let fallbackTemplates = []
let fallbackQuotes = []

async function loadArray(key, fallback) {
  if (!kvAvailable || !kv) {
    return readLocalDevArray(key, fallback)
  }
  try {
    const data = await kv.get(key)
    const parsed = typeof data === 'string' ? (data ? JSON.parse(data) : null) : data
    const result = Array.isArray(parsed) ? parsed : []
    if (result.length > 0) return result
    return readLocalDevArray(key, fallback)
  } catch {
    return readLocalDevArray(key, fallback)
  }
}

export async function getAllQuoteTemplates() {
  const result = await loadArray(TEMPLATES_KV_KEY, fallbackTemplates)
  fallbackTemplates = result
  return result
}

export async function saveAllQuoteTemplates(templates) {
  fallbackTemplates = templates
  await writeLocalDevArray(TEMPLATES_KV_KEY, templates)
  if (!kvAvailable || !kv) return
  try {
    await kv.set(TEMPLATES_KV_KEY, templates).catch(() => kv.set(TEMPLATES_KV_KEY, JSON.stringify(templates)))
  } catch (e) {
    console.warn('KV save failed (quote_templates)', e.message)
  }
}

async function loadQuotesArray() {
  if (!kvAvailable || !kv) {
    const local = await readLocalDevArray(QUOTES_KV_KEY, fallbackQuotes)
    fallbackQuotes = Array.isArray(local) ? local : []
    return fallbackQuotes
  }
  const data = await kv.get(QUOTES_KV_KEY)
  if (data == null) return []
  const parsed = typeof data === 'string' ? (data ? JSON.parse(data) : []) : data
  if (!Array.isArray(parsed)) throw new Error('Could not read quotes')
  return parsed
}

function quoteIds(quotes) {
  return new Set((quotes || []).map((quote) => quote?.id).filter(Boolean))
}

async function writeQuotesArray(quotes) {
  if (!Array.isArray(quotes)) throw new Error('Could not save quotes')
  fallbackQuotes = quotes
  if (!kvAvailable || !kv) {
    await writeLocalDevArray(QUOTES_KV_KEY, quotes)
    return quotes
  }
  try {
    await kv.set(QUOTES_KV_KEY, quotes)
  } catch {
    await kv.set(QUOTES_KV_KEY, JSON.stringify(quotes))
  }
  const confirmed = await loadQuotesArray()
  const confirmedIds = quoteIds(confirmed)
  const missing = [...quoteIds(quotes)].filter((id) => !confirmedIds.has(id))
  if (missing.length) throw new Error('Could not save quotes')
  return confirmed
}

/**
 * Read-modify-write under the quotes KV lock.
 * mutatorFn receives the freshly loaded array and returns the next array.
 * Return undefined to leave storage unchanged.
 * Throws if the lock cannot be acquired or the write does not read back.
 */
export async function mutateQuotes(mutatorFn) {
  const run = async () => {
    const all = await loadQuotesArray()
    const next = await mutatorFn(all)
    if (next === undefined) return all
    if (!Array.isArray(next)) throw new Error('Could not save quotes')
    return writeQuotesArray(next)
  }
  if (!kvAvailable || !kv) return run()
  const locked = await withKvLock(QUOTES_LOCK_KEY, run, { ttlMs: 15000, maxWaitMs: 20000 })
  if (locked === null) throw new Error('Could not save quotes')
  return locked
}

/** Keep a terminal client response if a stale writer still has sent/draft. */
export function mergeStoredQuote(fresh, incoming) {
  if (!fresh) return incoming
  if (!incoming) return fresh
  const next = { ...fresh, ...incoming, id: fresh.id }
  if (TERMINAL_QUOTE_STATUSES.has(fresh.status) && !TERMINAL_QUOTE_STATUSES.has(incoming.status)) {
    next.status = fresh.status
    next.clientResponse = fresh.clientResponse ?? incoming.clientResponse
    next.acceptedLineIds = fresh.acceptedLineIds
    next.acceptedSubtotal = fresh.acceptedSubtotal
    next.acceptedTax = fresh.acceptedTax
    next.acceptedTotal = fresh.acceptedTotal
    next.paidAt = fresh.paidAt
  }
  const freshViews = fresh.viewTracking?.viewCount || 0
  const incomingViews = incoming.viewTracking?.viewCount || 0
  if (freshViews > incomingViews && next.viewTracking) {
    next.viewTracking = {
      ...next.viewTracking,
      viewCount: freshViews,
      firstViewedAt: fresh.viewTracking?.firstViewedAt || next.viewTracking.firstViewedAt,
    }
  }
  return next
}

export async function getAllQuotes() {
  return loadQuotesArray()
}

/** Merge these quotes onto the freshly loaded array. Does not drop ids saved by a concurrent writer. */
export async function saveAllQuotes(quotes) {
  if (!Array.isArray(quotes)) throw new Error('Could not save quotes')
  return mutateQuotes((fresh) => {
    const next = fresh.map((quote) => ({ ...quote }))
    const indexById = new Map(next.map((quote, index) => [quote.id, index]))
    for (const quote of quotes) {
      if (!quote?.id) continue
      const idx = indexById.get(quote.id)
      if (idx == null) {
        indexById.set(quote.id, next.length)
        next.push(quote)
      } else {
        next[idx] = mergeStoredQuote(next[idx], quote)
      }
    }
    return next
  })
}

export async function getQuoteById(quoteId) {
  const all = await getAllQuotes()
  const idx = all.findIndex((q) => q.id === quoteId)
  if (idx === -1) return { quote: null, index: -1, all }
  return { quote: all[idx], index: idx, all }
}

export async function updateQuoteAtIndex(_all, _index, quote) {
  if (!quote?.id) throw new Error('Could not save quotes')
  const saved = await mutateQuotes((fresh) => {
    const idx = fresh.findIndex((row) => row.id === quote.id)
    const next = fresh.slice()
    if (idx === -1) next.push(quote)
    else next[idx] = mergeStoredQuote(fresh[idx], quote)
    return next
  })
  const stored = saved.find((row) => row.id === quote.id)
  if (!stored) throw new Error('Could not save quotes')
  return stored
}

/**
 * Accept, decline, or request a change. Refuses the write when the quote
 * already has a terminal status, so a parallel request cannot also succeed.
 */
export async function commitQuoteClientResponse(quote) {
  if (!quote?.id) throw new Error('Could not save quotes')
  let conflict = null
  const saved = await mutateQuotes((fresh) => {
    const idx = fresh.findIndex((row) => row.id === quote.id)
    const current = idx === -1 ? null : fresh[idx]
    if (!current) {
      conflict = { missing: true }
      return undefined
    }
    if (TERMINAL_QUOTE_STATUSES.has(current.status)) {
      conflict = current
      return undefined
    }
    const next = fresh.slice()
    next[idx] = mergeStoredQuote(current, quote)
    return next
  })
  if (conflict?.missing) throw new Error('Could not save quotes')
  if (conflict) return { ok: false, quote: conflict }
  const stored = saved.find((row) => row.id === quote.id)
  if (!stored) throw new Error('Could not save quotes')
  return { ok: true, quote: stored }
}

/**
 * Store a checkout session only while the quote is still accepted.
 * A paid or declined quote read inside the lock is left unchanged.
 */
export async function commitQuoteCheckoutSession(quote) {
  if (!quote?.id || !quote.stripeSessionId) throw new Error('Could not save quotes')
  let blocked = null
  const saved = await mutateQuotes((fresh) => {
    const idx = fresh.findIndex((row) => row.id === quote.id)
    const current = idx === -1 ? null : fresh[idx]
    if (!current) {
      blocked = { status: 404, error: 'Quote not found' }
      return undefined
    }
    if (current.status === 'paid') {
      blocked = { status: 400, error: 'Quote is already paid', quote: current }
      return undefined
    }
    if (current.status !== 'accepted') {
      blocked = TERMINAL_QUOTE_STATUSES.has(current.status)
        ? { status: 410, error: 'This quote has already been responded to', quote: current }
        : { status: 400, error: 'Quote must be accepted before payment', quote: current }
      return undefined
    }
    const next = fresh.slice()
    next[idx] = {
      ...current,
      stripeSessionId: quote.stripeSessionId,
      updatedAt: quote.updatedAt || current.updatedAt,
    }
    return next
  })
  if (blocked) return { ok: false, ...blocked }
  const stored = saved.find((row) => row.id === quote.id)
  if (!stored) throw new Error('Could not save quotes')
  return { ok: true, quote: stored }
}
