import { describe, it, expect } from 'vitest'
import { isBootAppReady } from '../bootAppReady'

describe('isBootAppReady', () => {
  it('holds while auth is loading', () => {
    expect(isBootAppReady({
      authLoading: true,
      basemapStatus: 'ready',
      mapReady: true,
      currentUser: { uid: 'u1' },
      leadsBootSettled: true,
    })).toBe(false)
  })

  it('holds while basemap is loading', () => {
    expect(isBootAppReady({
      authLoading: false,
      basemapStatus: 'loading',
      mapReady: false,
      currentUser: { uid: 'u1' },
      leadsBootSettled: true,
    })).toBe(false)
  })

  it('holds until MapGL onLoad when basemap is ready', () => {
    expect(isBootAppReady({
      authLoading: false,
      basemapStatus: 'ready',
      mapReady: false,
      currentUser: { uid: 'u1' },
      leadsBootSettled: true,
    })).toBe(false)
  })

  it('holds until first leads pass for signed-in users', () => {
    expect(isBootAppReady({
      authLoading: false,
      basemapStatus: 'ready',
      mapReady: true,
      currentUser: { uid: 'u1' },
      leadsBootSettled: false,
    })).toBe(false)
    expect(isBootAppReady({
      authLoading: false,
      basemapStatus: 'ready',
      mapReady: true,
      currentUser: { uid: 'u1' },
      leadsBootSettled: true,
      leadsLoading: true,
    })).toBe(false)
  })

  it('is ready when auth, map, and leads have settled', () => {
    expect(isBootAppReady({
      authLoading: false,
      basemapStatus: 'ready',
      mapReady: true,
      currentUser: { uid: 'u1' },
      leadsBootSettled: true,
      leadsLoading: false,
    })).toBe(true)
  })

  it('does not wait for leads when signed out', () => {
    expect(isBootAppReady({
      authLoading: false,
      basemapStatus: 'ready',
      mapReady: true,
      currentUser: null,
      leadsBootSettled: false,
    })).toBe(true)
  })

  it('does not wait on the map for desktop Home', () => {
    expect(isBootAppReady({
      authLoading: false,
      basemapStatus: 'loading',
      mapReady: false,
      currentUser: { uid: 'u1' },
      leadsBootSettled: true,
      mapRequired: false,
    })).toBe(true)
  })

  it('allows reveal on basemap error without mapReady', () => {
    expect(isBootAppReady({
      authLoading: false,
      basemapStatus: 'error',
      mapReady: false,
      currentUser: null,
    })).toBe(true)
  })
})
