export const FIREBASE_WEB_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
]

export function missingFirebaseEnvKeys(env = {}) {
  return FIREBASE_WEB_ENV_KEYS.filter((key) => !String(env?.[key] ?? '').trim())
}

export function firebaseStartupMessage(env = {}) {
  const missing = missingFirebaseEnvKeys(env)
  if (!missing.length) return null
  return `Missing ${missing.join(', ')}. Add them to .env.local before building the iOS app.`
}

/** GitHub Actions builds the web bundle without the iOS env file. Local and Xcode builds do not. */
export function firebaseBuildShouldFail({ env = {}, ci } = {}) {
  if (String(ci || '') === 'true') return false
  return missingFirebaseEnvKeys(env).length > 0
}

export function renderFirebaseStartupError(doc, message) {
  const root = doc?.getElementById?.('root')
  if (!root) return
  root.replaceChildren()
  const panel = doc.createElement('div')
  panel.setAttribute('role', 'alert')
  panel.style.cssText = 'min-height:100vh;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:24px;background:#0a0a0a;color:#fff;font-family:system-ui,sans-serif;'
  const card = doc.createElement('div')
  card.style.cssText = 'max-width:28rem;'
  const title = doc.createElement('h1')
  title.textContent = 'KnockScout cannot start'
  title.style.cssText = 'font-size:1.25rem;margin:0 0 0.75rem;'
  const body = doc.createElement('p')
  body.textContent = message
  body.style.cssText = 'margin:0;line-height:1.5;'
  card.append(title, body)
  panel.append(card)
  root.append(panel)
}
