/** Share-email matching. Plus-addresses must stay intact (never treat '+' as a space). */

export function normalizeShareEmail(email) {
  return String(email || '').trim().toLowerCase()
}

export function collectOwnerEmails(resources) {
  const emails = new Set()
  for (const row of resources || []) {
    const owner = normalizeShareEmail(row?.ownerEmail)
    if (owner) emails.add(owner)
  }
  return emails
}

export function unknownShareEmails(requested, known) {
  return (requested || []).filter((email) => !known.has(normalizeShareEmail(email)))
}

export async function findRegisteredShareEmails(emails) {
  if (!emails?.length) return []
  try {
    const { getFirebaseAdminAuth } = await import('./firebaseAdmin.js')
    const auth = await getFirebaseAdminAuth()
    const found = []
    for (const email of emails) {
      try {
        const user = await auth.getUserByEmail(email)
        if (user?.uid) found.push(normalizeShareEmail(email))
      } catch {
        /* not a registered account */
      }
    }
    return found
  } catch {
    return []
  }
}
