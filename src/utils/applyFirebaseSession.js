/**
 * Hydrate Firebase Auth from Identity Toolkit tokens minted server-side.
 *
 * On Capacitor iOS, signInWithCustomToken often never resolves (accounts:lookup
 * hang in WKWebView). Writing the persisted auth user and reloading avoids that.
 */

/**
 * @param {import('firebase/auth').Auth} auth
 * @param {{
 *   idToken: string,
 *   refreshToken: string,
 *   expiresIn?: string|number,
 *   localId: string,
 *   email?: string|null,
 *   displayName?: string|null,
 *   photoUrl?: string|null,
 *   emailVerified?: boolean,
 *   googleSub?: string|null,
 * }} session
 */
export function applyFirebaseSessionAndReload(auth, session) {
  const apiKey = auth?.app?.options?.apiKey
  const appName = auth?.name || '[DEFAULT]'
  if (!apiKey || !session?.idToken || !session?.refreshToken || !session?.localId) {
    const err = new Error('Incomplete Firebase session from server.')
    err.code = 'google/session-incomplete'
    throw err
  }

  const storageKey = `firebase:authUser:${apiKey}:${appName}`
  const expiresInMs = (Number(session.expiresIn) || 3600) * 1000
  const providerUid = session.googleSub || session.localId
  const user = {
    uid: session.localId,
    email: session.email || null,
    emailVerified: Boolean(session.emailVerified),
    displayName: session.displayName || null,
    isAnonymous: false,
    photoURL: session.photoUrl || null,
    phoneNumber: null,
    tenantId: null,
    providerData: [
      {
        providerId: 'google.com',
        uid: providerUid,
        displayName: session.displayName || null,
        email: session.email || null,
        phoneNumber: null,
        photoURL: session.photoUrl || null,
      },
    ],
    stsTokenManager: {
      refreshToken: session.refreshToken,
      accessToken: session.idToken,
      expirationTime: Date.now() + expiresInMs,
    },
    createdAt: String(Date.now()),
    lastLoginAt: String(Date.now()),
    apiKey,
    appName,
  }

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(user))
  } catch (error) {
    const err = new Error('Could not persist Firebase session on this device.')
    err.code = 'google/session-persist-failed'
    err.cause = error
    throw err
  }

  window.location.reload()
}
