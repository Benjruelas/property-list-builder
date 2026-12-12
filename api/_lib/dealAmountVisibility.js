import { isTeamAdminMember, resolveMemberFeatures } from './teamFeatures.js'

/** Admins always see amounts. Members need the team flag and their own dealAmounts feature. */
export function viewerCanSeeDealAmounts(team, uid) {
  if (!team || !uid) return true
  const member = (team.members || []).find((row) => row?.uid === uid)
    || (team.ownerId === uid ? { uid, role: 'owner' } : null)
  if ((member && isTeamAdminMember(member, team, uid)) || team.ownerId === uid) return true
  if (team.membersCanSeeDealAmounts === false) return false
  if (!member) return false
  const features = resolveMemberFeatures(member, team, uid)
  return features?.dealAmounts !== false
}

/**
 * Money fields stored on deals, quotes, and finance lines.
 * Names are matched case-insensitively, and *Amount / *Value / *Price suffixes
 * cover schema fields such as dealValue and expectedValue.
 */
const MONEY_KEYS = new Set([
  'amount', 'value', 'price', 'total', 'subtotal', 'grandtotal',
  'profit', 'commission', 'commissionamount', 'commissionvalue',
  'dealvalue', 'expectedvalue', 'contractvalue', 'estimatedvalue',
  'saleprice', 'salesprice', 'jobvalue', 'projectvalue', 'contractamount',
  'balance', 'deposit', 'fee', 'discount', 'revenue', 'payout', 'cost',
  'tax', 'taxamount', 'taxtotal',
  'margin', 'marginpercent',
  'totalcost', 'totalsell', 'unitprice', 'unitcost', 'costtotal',
  'collected', 'outstanding', 'paid', 'unpaid',
])

export function isMoneyKey(key) {
  const normalized = String(key || '').replace(/[^a-z0-9]/gi, '').toLowerCase()
  if (!normalized) return false
  if (MONEY_KEYS.has(normalized)) return true
  return /(amount|price|profit|commission|subtotal|revenue|payout|dealvalue|expectedvalue|contractvalue|estimatedvalue)$/.test(normalized)
}

function stripMoneyTree(node, seen) {
  if (!node || typeof node !== 'object') return node
  if (seen.has(node)) return node
  seen.add(node)
  if (Array.isArray(node)) return node.map((item) => stripMoneyTree(item, seen))
  const next = { ...node }
  for (const key of Object.keys(next)) {
    if (isMoneyKey(key)) {
      delete next[key]
      continue
    }
    if (next[key] && typeof next[key] === 'object') {
      next[key] = stripMoneyTree(next[key], seen)
    }
  }
  return next
}

/** Copy a deal with payment, cost, quote, and scalar money fields removed. */
export function stripDealAmounts(deal) {
  if (!deal || typeof deal !== 'object') return deal
  return stripMoneyTree(deal, new Set())
}

function restoreMoneyFields(stripped, prev, seen) {
  if (!prev || typeof prev !== 'object' || seen.has(prev)) return stripped
  seen.add(prev)
  if (Array.isArray(prev)) {
    if (!Array.isArray(stripped)) return prev
    return prev.map((item, index) => restoreMoneyFields(stripped[index], item, seen))
  }
  const next = stripped && typeof stripped === 'object' && !Array.isArray(stripped)
    ? { ...stripped }
    : {}
  for (const key of Object.keys(prev)) {
    const prevVal = prev[key]
    if (isMoneyKey(key)) {
      next[key] = prevVal
      continue
    }
    if (key === 'payments' || key === 'costs') {
      next[key] = prevVal
      continue
    }
    if (prevVal && typeof prevVal === 'object') {
      next[key] = restoreMoneyFields(next[key], prevVal, seen)
    }
  }
  return next
}

export function redactPipelineAmounts(pipeline) {
  if (!pipeline || typeof pipeline !== 'object') return pipeline
  const next = { ...pipeline }
  if (Array.isArray(next.deals)) next.deals = next.deals.map(stripDealAmounts)
  if (Array.isArray(next.leads)) next.leads = next.leads.map(stripDealAmounts)
  return next
}

/** Walk a response and strip every deal, pipeline, or finance line the viewer must not see. */
export function redactDealPayload(value, canSee, seen = new Set()) {
  if (canSee || value == null || typeof value !== 'object') return value
  if (seen.has(value)) return value
  seen.add(value)
  if (Array.isArray(value)) return value.map((item) => redactDealPayload(item, false, seen))
  if (Array.isArray(value.deals) || Array.isArray(value.leads) || value.isTeamPipe || value.canonicalType === 'deals') {
    return redactPipelineAmounts(value)
  }
  if (
    Array.isArray(value.payments)
    || Array.isArray(value.costs)
    || Array.isArray(value.lineItems)
    || Array.isArray(value.quotes)
    || Object.keys(value).some((key) => isMoneyKey(key))
  ) {
    return stripDealAmounts(value)
  }
  const next = { ...value }
  for (const key of Object.keys(next)) {
    if (next[key] && typeof next[key] === 'object') {
      next[key] = redactDealPayload(next[key], false, seen)
    }
  }
  return next
}

/** Keep the stored finance lines when the viewer is not allowed to see or change amounts. */
export function keepStoredDealFinances(incoming, prev) {
  if (!incoming || typeof incoming !== 'object') return incoming
  if (!prev) return stripDealAmounts(incoming)
  const restored = restoreMoneyFields(stripDealAmounts(incoming), prev, new Set())
  restored.payments = Array.isArray(prev.payments) ? prev.payments : []
  restored.costs = Array.isArray(prev.costs) ? prev.costs : []
  return restored
}
