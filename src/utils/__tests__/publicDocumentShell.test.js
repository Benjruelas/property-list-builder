/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest'

function ensureMemoryStorage(name) {
  const current = globalThis[name]
  if (current && typeof current.getItem === 'function' && typeof current.removeItem === 'function') {
    return
  }
  const store = new Map()
  globalThis[name] = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) },
    clear: () => { store.clear() },
  }
}

ensureMemoryStorage('localStorage')

import {
  isPublicDocumentPath,
  preparePublicDocumentShell,
  restoreAppDocumentShell,
} from '../publicDocumentShell'

describe('isPublicDocumentPath', () => {
  it('detects short public document routes', () => {
    expect(isPublicDocumentPath('/r/abc123', '')).toBe(true)
    expect(isPublicDocumentPath('/q/abc123', '')).toBe(true)
    expect(isPublicDocumentPath('/', '?report=abc123')).toBe(true)
    expect(isPublicDocumentPath('/', '?panel=reports')).toBe(false)
  })
})

describe('preparePublicDocumentShell', () => {
  afterEach(() => {
    document.getElementById('initial-loader')?.remove()
    document.documentElement.removeAttribute('data-ui-theme')
    document.documentElement.style.background = ''
    document.documentElement.style.colorScheme = ''
    if (document.body) document.body.style.background = ''
    window.history.pushState({}, '', '/')
    localStorage.removeItem('app_settings')
  })

  it('removes the black boot splash and forces a light plate on public routes', () => {
    window.history.pushState({}, '', '/r/abc123')
    const boot = document.createElement('div')
    boot.id = 'initial-loader'
    document.body.appendChild(boot)
    window.__bootSplashOwnedByReact = true

    preparePublicDocumentShell()

    expect(document.getElementById('initial-loader')).toBeNull()
    expect(window.__bootSplashOwnedByReact).toBe(false)
    expect(document.documentElement.dataset.uiTheme).toBe('light')
    expect(document.documentElement.style.background).toBe('rgb(243, 244, 246)')
  })

  it('dismisses splash on the CRM shell without changing the saved theme', () => {
    window.history.pushState({}, '', '/')
    document.documentElement.dataset.uiTheme = 'dark'
    document.documentElement.style.background = 'rgb(0, 0, 0)'
    const boot = document.createElement('div')
    boot.id = 'initial-loader'
    document.body.appendChild(boot)

    preparePublicDocumentShell()

    expect(document.getElementById('initial-loader')).toBeNull()
    expect(document.documentElement.dataset.uiTheme).toBe('dark')
    expect(document.documentElement.style.background).toBe('rgb(0, 0, 0)')
  })

  it('restores the stored CRM theme after an overlay flips the plate', () => {
    localStorage.setItem('app_settings', JSON.stringify({ uiTheme: 'dark' }))
    document.documentElement.dataset.uiTheme = 'light'
    document.documentElement.style.background = 'rgb(243, 244, 246)'
    document.documentElement.style.colorScheme = 'light'

    restoreAppDocumentShell()

    expect(document.documentElement.dataset.uiTheme).toBe('dark')
    expect(document.documentElement.style.background).toBe('')
    expect(document.documentElement.style.colorScheme).toBe('')
  })
})
