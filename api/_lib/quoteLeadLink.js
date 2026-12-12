import { canEdit } from './access.js'

/** 404 when the caller cannot edit the lead a quote would be attached to. */
export function quoteLeadLinkError(found) {
  if (!found?.lead || !canEdit(found.access)) return 'Lead not found'
  return null
}
