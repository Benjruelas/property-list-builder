import { isTeamAdminMember, resolveMemberFeatures } from './teamFeatures.js'

/** Admins always see amounts. Members need the team flag and their own dealAmounts feature. */
export function viewerCanSeeDealAmounts(team, uid) {
  if (!team || !uid) return true
  const member = (team.members || []).find((row) => row?.uid === uid)
    || (team.ownerId === uid ? { uid, role: 'owner' } : null)
  if (!member) return true
  if (isTeamAdminMember(member, team, uid)) return true
  if (team.membersCanSeeDealAmounts === false) return false
  const features = resolveMemberFeatures(member, team, uid)
  return features?.dealAmounts !== false
}

function withoutAmounts(items) {
  if (!Array.isArray(items)) return items
  return items.map((item) => {
    if (!item || typeof item !== 'object' || !('amount' in item)) return item
    const next = { ...item }
    delete next.amount
    return next
  })
}

/** Copy a deal with payment and cost amounts removed. Names and settled flags stay. */
export function stripDealAmounts(deal) {
  if (!deal || typeof deal !== 'object') return deal
  return {
    ...deal,
    payments: withoutAmounts(deal.payments),
    costs: withoutAmounts(deal.costs),
  }
}

export function redactPipelineAmounts(pipeline) {
  if (!pipeline || typeof pipeline !== 'object' || !Array.isArray(pipeline.deals)) return pipeline
  return { ...pipeline, deals: pipeline.deals.map(stripDealAmounts) }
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
