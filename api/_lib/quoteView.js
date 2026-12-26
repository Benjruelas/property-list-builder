/** Recipient opens count; owner/sender/preview loads of the same URL do not. */
export function shouldRecordRecipientView({ preview, viewerUid, ownerId, senderUid } = {}) {
  if (preview === true) return false
  const viewer = String(viewerUid || '').trim()
  if (!viewer) return true
  if (ownerId && viewer === String(ownerId).trim()) return false
  if (senderUid && viewer === String(senderUid).trim()) return false
  return true
}

export function shouldRecordQuoteView(args) {
  return shouldRecordRecipientView(args)
}
