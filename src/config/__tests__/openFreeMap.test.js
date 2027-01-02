// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adaptOpenFreeMapStyle,
  fetchOpenFreeMapStreetStyle,
  getOpenFreeMapStreetStyleUrl,
  isOpenFreeMapResourceError,
  isOpenFreeMapStreetBuildEnabled,
  isValidOpenFreeMapStyle,
  OPENFREEMAP_ATTRIBUTION,
  OPENFREEMAP_DARK_STYLE_URL,
  OPENFREEMAP_LOCAL_OVERRIDE_KEY,
  OPENFREEMAP_STREET_STYLE_URL,
  parseOpenFreeMapFlag,
  readClientOpenFreeMapOverride,
  resolveOpenFreeMapStreetEnabled,
  themeOpenFreeMapStreetStyle,
} from '../openFreeMap'

const VALID_STYLE = {
  version: 8,
  sources: {
    openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    ne2_shaded: { type: 'raster', tiles: ['https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png'] },
  },
  layers: [{ id: 'background', type: 'background' }],
}

describe('parseOpenFreeMapFlag', () => {
  it('defaults to enabled and treats 0/false/off as disabled', () => {
    expect(parseOpenFreeMapFlag(undefined)).toBe(true)
    expect(parseOpenFreeMapFlag('')).toBe(true)
    expect(parseOpenFreeMapFlag('1')).toBe(true)
    expect(parseOpenFreeMapFlag('0')).toBe(false)
    expect(parseOpenFreeMapFlag('false')).toBe(false)
    expect(parseOpenFreeMapFlag('OFF')).toBe(false)
  })
})

describe('OpenFreeMap style helpers', () => {
  it('accepts a MapLibre v8 style and stamps attribution', () => {
    expect(isValidOpenFreeMapStyle(VALID_STYLE)).toBe(true)
    expect(isValidOpenFreeMapStyle({ version: 8, sources: {}, layers: [] })).toBe(false)
    const adapted = adaptOpenFreeMapStyle(VALID_STYLE)
    expect(adapted.metadata['knockscout:provider']).toBe('openfreemap')
    expect(adapted.sources.ne2_shaded.attribution).toBe(OPENFREEMAP_ATTRIBUTION)
    expect(adapted.sources.openmaptiles.attribution).toBe(OPENFREEMAP_ATTRIBUTION)
    expect(OPENFREEMAP_ATTRIBUTION).toContain('OpenStreetMap')
    expect(OPENFREEMAP_ATTRIBUTION).toContain('OpenFreeMap')
  })

  it('picks OpenFreeMap street styles from the UI theme', () => {
    expect(getOpenFreeMapStreetStyleUrl('light')).toBe(OPENFREEMAP_STREET_STYLE_URL)
    expect(getOpenFreeMapStreetStyleUrl('dark')).toBe(OPENFREEMAP_DARK_STYLE_URL)
    expect(getOpenFreeMapStreetStyleUrl('glass')).toBe(OPENFREEMAP_DARK_STYLE_URL)
  })

  it('lifts dark labels and retints glass fills', () => {
    const dark = themeOpenFreeMapStreetStyle({
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': 'rgb(12,12,12)' } },
        { id: 'place_city', type: 'symbol', paint: { 'text-color': 'rgb(101,101,101)' } },
      ],
    }, 'dark')
    expect(dark.layers[1].paint['text-color']).toBe('#f1f5f9')

    const glass = adaptOpenFreeMapStyle({
      version: 8,
      sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': 'rgb(12,12,12)' } },
        { id: 'water', type: 'fill', paint: { 'fill-color': 'rgb(27,27,29)' } },
        { id: 'place_city', type: 'symbol', paint: { 'text-color': 'rgb(101,101,101)' } },
      ],
    }, { theme: 'glass' })
    expect(glass.metadata['knockscout:theme']).toBe('glass')
    expect(glass.layers[0].paint['background-color']).toBe('#121826')
    expect(glass.layers[1].paint['fill-color']).toBe('#1a2740')
    expect(glass.layers[2].paint['text-color']).toBe('#e0f2fe')
  })

  it('detects OpenFreeMap resource errors', () => {
    expect(isOpenFreeMapResourceError({ url: 'https://tiles.openfreemap.org/planet/1/2/3.pbf' })).toBe(true)
    expect(isOpenFreeMapResourceError({ url: '/api/tiles?z=1' })).toBe(false)
  })
})

describe('client OpenFreeMap overrides', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
    vi.unstubAllEnvs()
  })

  it('reads query and localStorage kill switches', () => {
    expect(readClientOpenFreeMapOverride()).toBeNull()
    window.history.replaceState({}, '', '/?openfreemap=0')
    expect(readClientOpenFreeMapOverride()).toBe(false)
    window.history.replaceState({}, '', '/')
    window.localStorage.setItem(OPENFREEMAP_LOCAL_OVERRIDE_KEY, '0')
    expect(readClientOpenFreeMapOverride()).toBe(false)
  })

  it('honors VITE_OPENFREEMAP_STREET=0', () => {
    vi.stubEnv('VITE_OPENFREEMAP_STREET', '0')
    expect(isOpenFreeMapStreetBuildEnabled()).toBe(false)
  })
})

describe('fetchOpenFreeMapStreetStyle', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('returns an adapted style on success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => VALID_STYLE,
    })))
    const style = await fetchOpenFreeMapStreetStyle({ theme: 'light' })
    expect(style.sources.openmaptiles.url).toContain('openfreemap.org')
    expect(style.metadata['knockscout:theme']).toBe('light')
    expect(fetch).toHaveBeenCalledWith(
      'https://tiles.openfreemap.org/planet',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(style.layers.some((layer) => layer.id === 'basemap-street-label')).toBe(true)
    expect(style.layers.some((layer) => layer.type === 'symbol' && layer.layout?.['icon-image'])).toBe(false)
  })

  it('builds distinct custom styles for dark and glass themes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({}),
    })))
    const dark = await fetchOpenFreeMapStreetStyle({ theme: 'dark' })
    const glass = await fetchOpenFreeMapStreetStyle({ theme: 'glass' })
    expect(dark.metadata['knockscout:theme']).toBe('dark')
    expect(glass.metadata['knockscout:theme']).toBe('glass')
    expect(dark.layers.find((layer) => layer.id === 'background').paint['background-color']).toBe('#0a0a0a')
    expect(glass.layers.find((layer) => layer.id === 'background').paint['background-color']).toBe('#121826')
  })

  it('aborts a hung style fetch after the timeout', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('Aborted')
        err.name = 'AbortError'
        reject(err)
      })
    })))

    const pending = fetchOpenFreeMapStreetStyle({ timeoutMs: 40 })
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(40)
    await assertion
  })
})

describe('resolveOpenFreeMapStreetEnabled', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  it('returns false when the server flag is off', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ openFreeMapStreet: false }),
    })))
    await expect(resolveOpenFreeMapStreetEnabled()).resolves.toBe(false)
  })

  it('defaults on when map-config is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('network')
    }))
    await expect(resolveOpenFreeMapStreetEnabled()).resolves.toBe(true)
  })
})
