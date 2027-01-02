import { useState, useEffect, useRef, useCallback } from 'react'
import { buildMapStyle } from '../config/buildMapStyle'
import { getMapboxFallbackSource, normalizeGoogleSource } from '../config/mapProviders'
import {
  fetchOpenFreeMapStreetStyle,
  isOpenFreeMapResourceError,
  OPENFREEMAP_TILE_ERROR_FALLBACK_THRESHOLD,
  resolveOpenFreeMapStreetEnabled,
} from '../config/openFreeMap'
import { resolveApiUrl } from '../utils/apiBase'
import { normalizeUiTheme } from '../utils/uiTheme'

const SESSION_REFRESH_BUFFER_MS = 120_000
/** Max wait for Google tiles session so the boot splash cannot hang forever (iOS/Safari). */
export const BASEMAP_SESSION_FETCH_TIMEOUT_MS = 10_000
export const BASEMAP_SESSION_STORAGE_KEY = 'knockscout_basemap_sessions'

function readPersistedSession(mapStyleSetting) {
  try {
    const raw = sessionStorage.getItem(BASEMAP_SESSION_STORAGE_KEY)
    if (!raw) return null
    const all = JSON.parse(raw)
    const entry = all[mapStyleSetting]
    if (!entry?.expiry || entry.useClientFallback) return null
    if (Date.now() > entry.expiry - SESSION_REFRESH_BUFFER_MS) return null
    return entry
  } catch {
    return null
  }
}

function persistSession(mapStyleSetting, data) {
  try {
    const raw = sessionStorage.getItem(BASEMAP_SESSION_STORAGE_KEY)
    const all = raw ? JSON.parse(raw) : {}
    all[mapStyleSetting] = data
    sessionStorage.setItem(BASEMAP_SESSION_STORAGE_KEY, JSON.stringify(all))
  } catch {
    /* ignore quota / private mode */
  }
}

function readyStateFromSession(mapStyleSetting, sessionData, uiTheme) {
  return {
    mapStyle: buildMapStyle(normalizeGoogleSource(sessionData), mapStyleSetting, { uiTheme }),
    basemapStatus: 'ready',
    basemapProvider: 'google',
  }
}

function loadingState() {
  return { mapStyle: null, basemapStatus: 'loading', basemapProvider: null }
}

/**
 * Fetch Google Map Tiles session with an AbortController timeout.
 * Exported for unit tests.
 * @param {string} mapStyleSetting
 * @param {{ timeoutMs?: number }} [opts]
 */
export async function fetchGoogleTilesSession(mapStyleSetting, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? BASEMAP_SESSION_FETCH_TIMEOUT_MS
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(
      resolveApiUrl(`/api/google-tiles-session?mapType=${encodeURIComponent(mapStyleSetting)}`),
      { signal: controller.signal },
    )
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * Loads the basemap for the active map style.
 * Street prefers a theme-matched OpenFreeMap style, then Google, then Mapbox.
 * Satellite (default) and hybrid stay on Google with a Mapbox fallback and ignore UI theme.
 * Reuses a valid Google session from sessionStorage so repeat visits skip the API round-trip.
 * @param {'satellite' | 'street' | 'hybrid'} mapStyleSetting
 * @param {{ onTileUrlRefresh?: (tileUrl: string) => void, enabled?: boolean, uiTheme?: string }} [options]
 */
export function useBasemapStyle(mapStyleSetting, options = {}) {
  const enabled = options.enabled !== false
  const uiTheme = normalizeUiTheme(options.uiTheme)
  const streetThemeKey = mapStyleSetting === 'street' ? uiTheme : 'invariant'
  const onTileUrlRefreshRef = useRef(options.onTileUrlRefresh)
  onTileUrlRefreshRef.current = options.onTileUrlRefresh
  const uiThemeRef = useRef(uiTheme)
  uiThemeRef.current = uiTheme

  const [state, setState] = useState(() => {
    // Street may switch to OpenFreeMap; do not flash a cached Google street session.
    if (mapStyleSetting === 'street') return loadingState()
    const cached = readPersistedSession(mapStyleSetting)
    if (!cached) return loadingState()
    return readyStateFromSession(mapStyleSetting, cached, uiTheme)
  })

  const sessionCacheRef = useRef({})
  const loadIdRef = useRef(0)
  const skipOpenFreeMapRef = useRef(false)
  const openFreeMapErrorCountRef = useRef(0)
  const providerRef = useRef(state.basemapProvider)
  providerRef.current = state.basemapProvider

  const applyBasemapSource = useCallback((basemapSource, provider) => {
    setState({
      mapStyle: buildMapStyle(basemapSource, mapStyleSetting, { uiTheme: uiThemeRef.current }),
      basemapStatus: 'ready',
      basemapProvider: provider,
    })
  }, [mapStyleSetting])

  const applyOpenFreeMapStyle = useCallback((style) => {
    openFreeMapErrorCountRef.current = 0
    setState({
      mapStyle: style,
      basemapStatus: 'ready',
      basemapProvider: 'openfreemap',
    })
  }, [])

  const applyMapboxFallback = useCallback((background) => {
    const fallback = getMapboxFallbackSource(
      mapStyleSetting,
      mapStyleSetting === 'street' ? uiThemeRef.current : undefined,
    )
    if (!fallback) return false
    if (!background) {
      applyBasemapSource(fallback, 'mapbox')
    }
    return true
  }, [mapStyleSetting, applyBasemapSource])

  const loadGoogleOrMapbox = useCallback(async ({ background = false } = {}) => {
    const loadId = ++loadIdRef.current

    if (!background) {
      setState((prev) => (prev.basemapStatus === 'ready' ? prev : { ...prev, basemapStatus: 'loading' }))
    }

    try {
      const res = await fetchGoogleTilesSession(mapStyleSetting)
      if (res.ok) {
        const data = await res.json()
        if (loadId !== loadIdRef.current) return

        if (data.useClientFallback) {
          if (background) return
          if (!applyMapboxFallback(false)) {
            setState({ mapStyle: null, basemapStatus: 'error', basemapProvider: null })
          }
          return
        }

        sessionCacheRef.current[mapStyleSetting] = data
        persistSession(mapStyleSetting, data)

        if (background) {
          onTileUrlRefreshRef.current?.(normalizeGoogleSource(data).tileUrl)
          return
        }

        applyBasemapSource(normalizeGoogleSource(data), 'google')
        return
      }
    } catch {
      /* timeout / network — fall through to Mapbox */
    }

    if (loadId !== loadIdRef.current) return

    if (!applyMapboxFallback(background)) {
      if (!background) {
        setState({
          mapStyle: null,
          basemapStatus: 'error',
          basemapProvider: null,
        })
      }
    }
  }, [mapStyleSetting, applyBasemapSource, applyMapboxFallback])

  const loadBasemap = useCallback(async ({ background = false } = {}) => {
    if (mapStyleSetting === 'street' && !skipOpenFreeMapRef.current) {
      const loadId = ++loadIdRef.current
      if (!background) {
        setState((prev) => (prev.basemapStatus === 'ready' ? prev : { ...prev, basemapStatus: 'loading' }))
      }
      try {
        const ofmEnabled = await resolveOpenFreeMapStreetEnabled()
        if (loadId !== loadIdRef.current) return
        if (ofmEnabled) {
          const style = await fetchOpenFreeMapStreetStyle({ theme: uiThemeRef.current })
          if (loadId !== loadIdRef.current) return
          applyOpenFreeMapStyle(style)
          return
        }
      } catch {
        /* style/config timeout or invalid JSON — fall through to Google/Mapbox */
      }
      if (loadId !== loadIdRef.current) return
    }

    await loadGoogleOrMapbox({ background })
  }, [mapStyleSetting, streetThemeKey, applyOpenFreeMapStyle, loadGoogleOrMapbox])

  const fallbackStreetBasemap = useCallback(() => {
    if (mapStyleSetting !== 'street') return
    skipOpenFreeMapRef.current = true
    loadGoogleOrMapbox({ background: false })
  }, [mapStyleSetting, loadGoogleOrMapbox])

  const reportBasemapError = useCallback((err) => {
    if (providerRef.current !== 'openfreemap') return
    if (!isOpenFreeMapResourceError(err)) return
    openFreeMapErrorCountRef.current += 1
    const url = String(err?.url || err?.message || '')
    const status = Number(err?.status)
    const styleFailed = url.includes('/styles/')
    const serverFailed = Number.isFinite(status) && status >= 500
    if (
      styleFailed
      || serverFailed
      || openFreeMapErrorCountRef.current >= OPENFREEMAP_TILE_ERROR_FALLBACK_THRESHOLD
    ) {
      fallbackStreetBasemap()
    }
  }, [fallbackStreetBasemap])

  useEffect(() => {
    skipOpenFreeMapRef.current = false
    openFreeMapErrorCountRef.current = 0
  }, [mapStyleSetting, streetThemeKey])

  useEffect(() => {
    if (!enabled) return undefined
    if (mapStyleSetting !== 'street') {
      const persisted = readPersistedSession(mapStyleSetting)
      if (persisted) {
        sessionCacheRef.current[mapStyleSetting] = persisted
        setState(readyStateFromSession(mapStyleSetting, persisted, uiThemeRef.current))
        loadBasemap({ background: true })
        return
      }
    }
    loadBasemap({ background: false })
  }, [enabled, mapStyleSetting, streetThemeKey, loadBasemap])

  useEffect(() => {
    if (!enabled) return undefined
    const cached = sessionCacheRef.current[mapStyleSetting]
    if (!cached?.expiry || state.basemapProvider !== 'google' || state.basemapStatus !== 'ready') return undefined

    const refreshIn = cached.expiry - Date.now() - SESSION_REFRESH_BUFFER_MS
    if (refreshIn <= 0) {
      loadBasemap({ background: true })
      return undefined
    }

    const timer = window.setTimeout(() => loadBasemap({ background: true }), refreshIn)
    return () => window.clearTimeout(timer)
  }, [enabled, mapStyleSetting, state.basemapProvider, state.basemapStatus, loadBasemap])

  return {
    mapStyle: state.mapStyle,
    basemapStatus: state.basemapStatus,
    basemapProvider: state.basemapProvider,
    retryBasemap: () => {
      skipOpenFreeMapRef.current = false
      openFreeMapErrorCountRef.current = 0
      return loadBasemap({ background: false })
    },
    fallbackStreetBasemap,
    reportBasemapError,
  }
}
