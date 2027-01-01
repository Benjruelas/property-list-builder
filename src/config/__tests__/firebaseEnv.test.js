/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import {
  firebaseBuildShouldFail,
  firebaseStartupMessage,
  renderFirebaseStartupError,
} from '../firebaseEnv'

describe('firebase web config', () => {
  it('names the missing build keys and skips the failure on CI', () => {
    const env = { VITE_FIREBASE_PROJECT_ID: 'knockscout' }
    expect(firebaseStartupMessage(env)).toContain('VITE_FIREBASE_API_KEY')
    expect(firebaseStartupMessage(env)).toContain('.env.local')
    expect(firebaseBuildShouldFail({ env, ci: '' })).toBe(true)
    expect(firebaseBuildShouldFail({ env, ci: 'true' })).toBe(false)
    expect(firebaseStartupMessage({
      VITE_FIREBASE_API_KEY: 'k',
      VITE_FIREBASE_PROJECT_ID: 'p',
      VITE_FIREBASE_APP_ID: 'a',
    })).toBeNull()
  })

  it('renders a readable startup error instead of leaving #root empty', () => {
    document.body.innerHTML = '<div id="root"></div>'
    renderFirebaseStartupError(document, 'Missing VITE_FIREBASE_API_KEY. Add them to .env.local before building the iOS app.')
    expect(document.querySelector('[role="alert"]').textContent).toContain('KnockScout cannot start')
    expect(document.querySelector('[role="alert"]').textContent).toContain('VITE_FIREBASE_API_KEY')
  })
})
