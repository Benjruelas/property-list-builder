import { describe, expect, it } from 'vitest'
import { server } from './msw/server.js'
import { http, HttpResponse } from 'msw'
import { upstreamCalls, upstreamOverrides } from './msw/upstreamState.js'

describe('MSW upstream mocks', () => {
  it('mocks LandRecords, Google tiles, Mapbox geocoding, and Resend', async () => {
    const wfs = await fetch('https://api.landrecords.us/pro/wfs', { method: 'POST', body: '<xml/>' })
    const tiles = await fetch('https://tile.googleapis.com/v1/2dtiles/17/1/2?session=s&key=k')
    const geo = await fetch('https://api.mapbox.com/geocoding/v5/mapbox.places/main.json?access_token=t')
    const mail = await fetch('https://api.resend.com/emails', { method: 'POST', body: '{}' })

    expect(wfs.ok).toBe(true)
    expect(tiles.ok).toBe(true)
    expect(geo.ok).toBe(true)
    expect(mail.ok).toBe(true)
    expect(upstreamCalls.landRecords).toBe(1)
    expect(upstreamCalls.googleTiles).toBe(1)
    expect(upstreamCalls.mapbox).toBe(1)
    expect(upstreamCalls.resend).toBe(1)
  })

  it('can simulate upstream 429 and 500 responses', async () => {
    upstreamOverrides.landRecordsStatus = 429
    upstreamOverrides.googleTilesStatus = 500
    upstreamOverrides.mapboxStatus = 429
    upstreamOverrides.resendStatus = 500

    expect((await fetch('https://api.landrecords.us/pro/wms')).status).toBe(429)
    expect((await fetch('https://tile.googleapis.com/v1/2dtiles/1/2/3')).status).toBe(500)
    expect((await fetch('https://api.mapbox.com/geocoding/v5/mapbox.places/x.json')).status).toBe(429)
    expect((await fetch('https://api.resend.com/emails', { method: 'POST' })).status).toBe(500)

    server.use(
      http.post('https://api.landrecords.us/pro/wfs', () => HttpResponse.json({ error: 'nope' }, { status: 500 })),
    )
    expect((await fetch('https://api.landrecords.us/pro/wfs', { method: 'POST' })).status).toBe(500)
  })
})
