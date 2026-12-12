/**
 * Name shown for a teammate. Profile and Firebase Auth win over the email
 * local-part, which is only a last resort (plus-addresses are not names).
 */
export function pickMemberDisplayName({ profileName = '', authName = '', email = '' } = {}) {
  const profile = String(profileName || '').trim()
  const auth = String(authName || '').trim()
  const local = String(email || '').split('@')[0].trim()
  return profile || auth || local
}

export async function resolveMemberDisplayName(member, {
  readProfile = async () => '',
  readAuthName = async () => '',
  cache = null,
} = {}) {
  const uid = String(member?.uid || '')
  const cached = uid && cache?.get(uid)
  if (cached) return pickMemberDisplayName({ ...cached, email: member?.email })

  let profileName = ''
  let authName = ''
  if (uid) {
    try {
      profileName = String(await readProfile(uid) || '').trim()
    } catch {
      profileName = ''
    }
    if (!profileName) {
      try {
        authName = String(await readAuthName(uid) || '').trim()
      } catch {
        authName = ''
      }
    }
    cache?.set(uid, { profileName, authName })
  }
  return pickMemberDisplayName({ profileName, authName, email: member?.email })
}
