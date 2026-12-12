/** Owner, or anyone who can already see the lead the quote is attached to. */
export function quoteVisibleToUser(quote, user, visibleLeadIds) {
  if (!quote || !user?.uid) return false
  if (quote.ownerId === user.uid) return true
  const leadId = quote.leadId == null ? '' : String(quote.leadId)
  return !!(leadId && visibleLeadIds?.has(leadId))
}
