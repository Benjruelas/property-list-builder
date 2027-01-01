// @vitest-environment jsdom

import React from 'react'
import { render, screen, waitFor, act, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', 'test-mapbox-token')

const {
  useBasemapStyle,
  fetchGoogleTilesSession,
  BASEMAP_SESSION_STORAGE_KEY,
} = await import('../useBasemapStyle')

function BasemapHarness({ mapStyle = 'satellite' }) {
  const { basemapStatus, basemapProvider } = useBasemapStyle(mapStyle)
  return (
    <span data-testid="status">
      {basemapStatus}:{basemapProvider || 'none'}
    </span>
  )
}

function FallbackHarness() {
  const { basemapStatus, basemapProvider, reportBasemapError } = useBasemapStyle('street')
  return (
    <div>
      <span data-testid="status">
        {basemapStatus}:{basemapProvider || 'none'}
      </span>
      <button
        type="button"
        onClick={() => {
          for (let i = 0; i < 4; i += 1) {
            reportBasemapError({ url: 'https://tiles.openfreemap.org/planet/1/0/0.pbf', status: 502 })
          }
        }}
      >
        fail tiles
      </button>
    </div>
  )
}

function abortError() {
  const err = new Error('Aborted')
  err.name = 'AbortError'
  return err
}

describe('fetchGoogleTilesSession timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('aborts a hung session fetch after the timeout', async () => {
    const fetchMock = vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(abortError())
      })
    }))
    vi.stubGlobal('fetch', fetchMock)

    let caught
    const pending = fetchGoogleTilesSession('satellite', { timeoutMs: 50 }).then(
      (v) => { caught = { ok: true, v } },
      (e) => { caught = { ok: false, e } },
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50)
    })
    await pending

    expect(caught?.ok).toBe(false)
    expect(caught?.e?.name).toBe('AbortError')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('useBasemapStyle fail-open on session failure', () => {
  beforeEach(() => {
    cleanup()
    sessionStorage.removeItem(BASEMAP_SESSION_STORAGE_KEY)
    vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', 'test-mapbox-token')
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    sessionStorage.clear()
  })

  it('falls back to Mapbox when the session fetch aborts/times out', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(abortError())))

    render(<BasemapHarness />)

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready:mapbox')
    })
  })

  it('sets error when session fails and Mapbox token is missing', async () => {
    vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', '')
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('network'))))

    render(<BasemapHarness />)

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('error:none')
    })
  })
})

const OPENFREEMAP_STYLE = {
  version: 8,
  sources: {
    openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
  },
  layers: [{ id: 'background', type: 'background' }],
}

function jsonResponse(body, ok = true) {
  return Promise.resolve({
    ok,
    json: async () => body,
  })
}

describe('useBasemapStyle street provider selection', () => {
  beforeEach(() => {
    cleanup()
    sessionStorage.removeItem(BASEMAP_SESSION_STORAGE_KEY)
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
    vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', 'test-mapbox-token')
    vi.stubEnv('VITE_OPENFREEMAP_STREET', '')
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    sessionStorage.clear()
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  it('uses OpenFreeMap for street when the style loads', async () => {
    const fetchMock = vi.fn((url) => {
      const href = String(url)
      if (href.includes('/api/map-config')) return jsonResponse({ openFreeMapStreet: true })
      if (href.includes('tiles.openfreemap.org/styles/bright')) return jsonResponse(OPENFREEMAP_STYLE)
      return Promise.reject(new Error(`unexpected ${href}`))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<BasemapHarness mapStyle="street" />)

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready:openfreemap')
    })
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('google-tiles-session'))).toBe(false)
  })

  it('falls back to Google street tiles when OpenFreeMap style fails', async () => {
    vi.stubGlobal('fetch', vi.fn((url) => {
      const href = String(url)
      if (href.includes('/api/map-config')) return jsonResponse({ openFreeMapStreet: true })
      if (href.includes('tiles.openfreemap.org/styles/bright')) return Promise.reject(new Error('ofm down'))
      if (href.includes('google-tiles-session')) {
        return jsonResponse({
          tileUrl: '/api/google-tiles-proxy?z={z}&x={x}&y={y}&session=test',
          expiry: Date.now() + 3_600_000,
          provider: 'google',
        })
      }
      return Promise.reject(new Error(`unexpected ${href}`))
    }))

    render(<BasemapHarness mapStyle="street" />)

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready:google')
    })
  })

  it('falls back to Mapbox street when OpenFreeMap and Google both fail', async () => {
    vi.stubGlobal('fetch', vi.fn((url) => {
      const href = String(url)
      if (href.includes('/api/map-config')) return jsonResponse({ openFreeMapStreet: true })
      if (href.includes('tiles.openfreemap.org')) return Promise.reject(new Error('ofm down'))
      if (href.includes('google-tiles-session')) return Promise.reject(abortError())
      return Promise.reject(new Error(`unexpected ${href}`))
    }))

    render(<BasemapHarness mapStyle="street" />)

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready:mapbox')
    })
  })

  it('skips OpenFreeMap when the server flag is off', async () => {
    const fetchMock = vi.fn((url) => {
      const href = String(url)
      if (href.includes('/api/map-config')) return jsonResponse({ openFreeMapStreet: false })
      if (href.includes('google-tiles-session')) {
        return jsonResponse({
          tileUrl: '/api/google-tiles-proxy?z={z}&x={x}&y={y}&session=test',
          expiry: Date.now() + 3_600_000,
          provider: 'google',
        })
      }
      return Promise.reject(new Error(`unexpected ${href}`))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<BasemapHarness mapStyle="street" />)

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready:google')
    })
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('openfreemap.org'))).toBe(false)
  })

  it('keeps satellite on Google and does not request OpenFreeMap', async () => {
    const fetchMock = vi.fn((url) => {
      const href = String(url)
      if (href.includes('google-tiles-session')) {
        return jsonResponse({
          tileUrl: '/api/google-tiles-proxy?z={z}&x={x}&y={y}&session=sat',
          expiry: Date.now() + 3_600_000,
          provider: 'google',
        })
      }
      return Promise.reject(new Error(`unexpected ${href}`))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<BasemapHarness mapStyle="satellite" />)

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready:google')
    })
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('openfreemap.org'))).toBe(false)
  })

  it('falls back after repeated OpenFreeMap tile errors', async () => {
    vi.stubGlobal('fetch', vi.fn((url) => {
      const href = String(url)
      if (href.includes('/api/map-config')) return jsonResponse({ openFreeMapStreet: true })
      if (href.includes('tiles.openfreemap.org/styles/bright')) return jsonResponse(OPENFREEMAP_STYLE)
      if (href.includes('google-tiles-session')) {
        return jsonResponse({
          tileUrl: '/api/google-tiles-proxy?z={z}&x={x}&y={y}&session=test',
          expiry: Date.now() + 3_600_000,
          provider: 'google',
        })
      }
      return Promise.reject(new Error(`unexpected ${href}`))
    }))

    render(<FallbackHarness />)

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready:openfreemap')
    })

    await act(async () => {
      screen.getByRole('button', { name: 'fail tiles' }).click()
    })

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('ready:google')
    })
  })
})
