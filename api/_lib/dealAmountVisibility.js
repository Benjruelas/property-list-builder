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

const LINE_MONEY_KEYS = [
  'amount', 'unitPrice', 'unitCost', 'costTotal', 'price', 'total', 'subtotal',
  'taxAmount', 'profit', 'margin', 'marginPercent', 'totalCost', 'totalSell',
]

function stripMoneyKeys(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item
  const next = { ...item }
  for (const key of LINE_MONEY_KEYS) delete next[key]
  if (Array.isArray(next.lineItems)) next.lineItems = next.lineItems.map(stripMoneyKeys)
  return next
}

/** Copy a deal with payment, cost, and quote amounts removed. Names and settled flags stay. */
export function stripDealAmounts(deal) {
  if (!deal || typeof deal !== 'object') return deal
  const next = { ...deal }
  for (const key of ['amount', 'value', 'price', 'total', 'profit', 'contractValue', 'estimatedValue']) {
    delete next[key]
  }
  if (Array.isArray(next.payments)) next.payments = next.payments.map(stripMoneyKeys)
  if (Array.isArray(next.costs)) next.costs = next.costs.map(stripMoneyKeys)
  if (Array.isArray(next.lineItems)) next.lineItems = next.lineItems.map(stripMoneyKeys)
  if (Array.isArray(next.quotes)) next.quotes = next.quotes.map(stripMoneyKeys)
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
  if (Array.isArray(value.payments) || Array.isArray(value.costs) || Array.isArray(value.lineItems)) {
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
  return {
    ...incoming,
    payments: Array.isArray(prev.payments) ? prev.payments : [],
    costs: Array.isArray(prev.costs) ? prev.costs : [],
  }
}
