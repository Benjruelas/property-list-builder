import { describe, expect, it, beforeEach } from 'vitest'
import {
  DEFAULT_SETTINGS,
  getSettings,
  normalizeMapStyle,
  normalizeParcelBoundaryColor,
  updateSettings,
  consumeSettingsMigrationPending,
} from '../settings'

const LS_KEY = 'app_settings'

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map()
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) },
    clear: () => { store.clear() },
  }
}

describe('normalizeParcelBoundaryColor', () => {
  it('replaces deprecated white values with the default blue', () => {
    expect(normalizeParcelBoundaryColor('#ffffff')).toBe('#2563eb')
    expect(normalizeParcelBoundaryColor('#FFFFFF')).toBe('#2563eb')
    expect(normalizeParcelBoundaryColor('#fff')).toBe('#2563eb')
    expect(normalizeParcelBoundaryColor('white')).toBe('#2563eb')
  })

  it('keeps supported parcel colors unchanged', () => {
    expect(normalizeParcelBoundaryColor('#ef4444')).toBe('#ef4444')
    expect(normalizeParcelBoundaryColor('#2563eb')).toBe('#2563eb')
  })
})

describe('getSettings parcel color migration', () => {
  beforeEach(() => {
    localStorage.clear()
    consumeSettingsMigrationPending()
  })

  it('migrates stored white parcel colors to the default', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({ parcelBoundaryColor: '#ffffff' }))
    const settings = getSettings()
    expect(settings.parcelBoundaryColor).toBe(DEFAULT_SETTINGS.parcelBoundaryColor)
    expect(JSON.parse(localStorage.getItem(LS_KEY)).parcelBoundaryColor).toBe(DEFAULT_SETTINGS.parcelBoundaryColor)
    expect(consumeSettingsMigrationPending()).toBe(true)
  })

  it('blocks saving white through updateSettings', () => {
    updateSettings({ parcelBoundaryColor: '#ffffff' })
    expect(getSettings().parcelBoundaryColor).toBe(DEFAULT_SETTINGS.parcelBoundaryColor)
  })
})

describe('normalizeMapStyle', () => {
  it('keeps supported styles and falls back to satellite', () => {
    expect(normalizeMapStyle('satellite')).toBe('satellite')
    expect(normalizeMapStyle('street')).toBe('street')
    expect(normalizeMapStyle('hybrid')).toBe('hybrid')
    expect(normalizeMapStyle('roads')).toBe('satellite')
    expect(normalizeMapStyle(undefined)).toBe('satellite')
  })
})

describe('getSettings default map style', () => {
  beforeEach(() => {
    localStorage.clear()
    consumeSettingsMigrationPending()
  })

  it('defaults to satellite when storage is empty', () => {
    expect(getSettings().mapStyle).toBe('satellite')
    expect(DEFAULT_SETTINGS.mapStyle).toBe('satellite')
  })

  it('resets a stored street style that was never chosen after the satellite restore', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({ mapStyle: 'street', uiTheme: 'dark' }))
    const settings = getSettings()
    expect(settings.mapStyle).toBe('satellite')
    expect(JSON.parse(localStorage.getItem(LS_KEY)).mapStyle).toBe('satellite')
    expect(consumeSettingsMigrationPending()).toBe(true)
  })

  it('keeps street after the user explicitly picks it', () => {
    updateSettings({ mapStyle: 'street' })
    expect(getSettings().mapStyle).toBe('street')
    expect(getSettings().mapStyleChosen).toBe(true)
  })

  it('keeps a stored hybrid choice', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({ mapStyle: 'hybrid' }))
    expect(getSettings().mapStyle).toBe('hybrid')
  })
})
