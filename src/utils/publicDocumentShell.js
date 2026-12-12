/**
 * Client-facing quote/report/form pages must not keep the CRM boot splash.
 * AppLoadingScreen claims #initial-loader and can leave it up after unmount,
 * which is a full-screen black overlay in Safari / the in-app browser.
 *
 * Light-plate styling is only for real public URLs (/r/, /q/, …). In-app
 * overlays reuse PublicReportPage on the CRM shell and must not flip the
 * user's saved Dark/Glass theme.
 */

import { applyUiThemeFromStorage } from './uiTheme'

const PUBLIC_PLATE = '#f3f4f6'

export function isPublicDocumentPath(pathname = '', search = '') {
  const path = String(pathname || '')
  if (/^\/(r|q|s)\/[^/]+/i.test(path)) return true
  if (/^\/(terms|privacy|reset-password)\/?$/i.test(path)) return true
  if (/^\/auth\//i.test(path)) return true
  const params = new URLSearchParams(search || '')
  return Boolean(params.get('report') || params.get('quote') || params.get('form'))
}

function dismissBootSplash() {
  try {
    window.__bootSplashOwnedByReact = false
  } catch {
    /* ignore */
  }

  const boot = document.getElementById('initial-loader')
  if (boot) boot.remove()

  try {
    window.__removeInitialLoader = () => {
      document.getElementById('initial-loader')?.remove()
    }
  } catch {
    /* ignore */
  }
}

function applyPublicLightPlate() {
  const root = document.documentElement
  root.dataset.uiTheme = 'light'
  root.style.background = PUBLIC_PLATE
  root.style.colorScheme = 'light'
  if (document.body) document.body.style.background = PUBLIC_PLATE

  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', PUBLIC_PLATE)
  let robots = document.querySelector('meta[name="robots"]')
  if (!robots) {
    robots = document.createElement('meta')
    robots.setAttribute('name', 'robots')
    document.head.appendChild(robots)
  }
  robots.setAttribute('content', 'noindex, nofollow')
}

function clearPublicLightPlate() {
  const root = document.documentElement
  root.style.background = ''
  root.style.backgroundColor = ''
  root.style.colorScheme = ''
  if (document.body) {
    document.body.style.background = ''
    document.body.style.backgroundColor = ''
  }
}

/**
 * @param {{ applyClientTheme?: boolean }} [options]
 * `applyClientTheme` defaults to true only on public document URLs.
 */
export function preparePublicDocumentShell(options = {}) {
  if (typeof document === 'undefined') return

  dismissBootSplash()

  const applyClientTheme = options.applyClientTheme ?? (
    typeof window !== 'undefined'
    && isPublicDocumentPath(window.location.pathname, window.location.search)
  )
  if (!applyClientTheme) return

  applyPublicLightPlate()
}

/** Re-apply the CRM theme after an in-app public overlay unmounts. */
export function restoreAppDocumentShell() {
  if (typeof document === 'undefined') return
  clearPublicLightPlate()
  applyUiThemeFromStorage()
}
