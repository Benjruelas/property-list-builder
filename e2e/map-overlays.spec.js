import { test, expect } from '@playwright/test'
import { createMockStore, installAppMocks } from './helpers/mockApi.js'
import { OWNER } from './helpers/users.js'
import { isDesktopProject, isPhoneProject, openDesktopNav, openOffice } from './helpers/app.js'

const OVERLAY_IDS = [
  'parcels-fill',
  'parcels-line',
  'parcels-selected-line',
  'parcels-label',
  'leads-map-glow',
  'leads-map-core',
  'leads-map-icon',
  'path-live-glow',
  'path-live-stroke',
]

async function openMapSettings(page, testInfo) {
  if (isDesktopProject(testInfo)) {
    await openDesktopNav(page, 'Settings')
  } else {
    await openOffice(page)
    await page.getByRole('dialog', { name: 'Office' }).getByRole('button', { name: 'Settings' }).click()
  }
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()
  await settings.getByRole('button', { name: 'Map', exact: true }).click()
  return settings
}

async function overlayLayerIds(page) {
  const raw = await page.locator('html').getAttribute('data-map-layers')
  const ids = String(raw || '').split(',').filter(Boolean)
  return OVERLAY_IDS.filter((id) => ids.includes(id)).sort()
}

test.describe('map overlays across basemaps', () => {
  test('keeps the same overlay layers on satellite and street', async ({ page }, testInfo) => {
    test.skip(!isPhoneProject(testInfo) && !isDesktopProject(testInfo), 'map shell')

    const store = createMockStore(OWNER, {
      leads: [{ id: 'lead-map-1', firstName: 'Pat', lastName: 'Ng', lat: 32.78, lng: -96.8, status: 'new' }],
    })
    await installAppMocks(page, { user: OWNER, store })
    await page.route('**/api/google-tiles-session**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tileUrl: '/e2e-basemap/{z}/{x}/{y}.png',
          expiry: Date.now() + 3_600_000,
          provider: 'google',
        }),
      })
    })
    const pixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    )
    await page.route('**/e2e-basemap/**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'image/png', body: pixel })
    })

    await page.goto('/')
    if (isDesktopProject(testInfo)) {
      await expect(page.getByRole('navigation', { name: 'App' })).toBeVisible({ timeout: 25_000 })
      await openDesktopNav(page, 'Map')
    } else {
      await expect(page.getByRole('button', { name: 'Office' })).toBeVisible({ timeout: 25_000 })
    }
    await expect.poll(async () => {
      const raw = await page.locator('html').getAttribute('data-map-layers')
      return String(raw || '')
    }, { timeout: 20_000 }).toContain('parcels-line')

    const satelliteOverlays = await overlayLayerIds(page)
    expect(satelliteOverlays).toEqual(expect.arrayContaining([
      'parcels-fill',
      'parcels-line',
      'parcels-selected-line',
      'path-live-stroke',
      'leads-map-glow',
    ]))
    await expect.poll(async () => {
      const ids = String(await page.locator('html').getAttribute('data-map-layers') || '').split(',')
      return ids.indexOf('parcels-line') > -1
        && ids.indexOf('parcels-line') < ids.indexOf('basemap-place-label')
        && ids.indexOf('path-live-stroke') < ids.indexOf('basemap-place-label')
        && ids.indexOf('leads-map-glow') > ids.indexOf('basemap-poi-label')
        && ids.indexOf('parcels-selected-line') > ids.indexOf('basemap-poi-label')
    }).toBe(true)

    const settings = await openMapSettings(page, testInfo)
    await settings.getByRole('button', { name: 'Street', exact: true }).click()
    await settings.getByTitle('Back').click()

    await expect.poll(async () => {
      const raw = await page.locator('html').getAttribute('data-map-layers')
      return String(raw || '').includes('basemap-street-label')
    }).toBe(true)

    const streetOverlays = await overlayLayerIds(page)
    expect(streetOverlays).toEqual(satelliteOverlays)
    await expect.poll(async () => {
      const ids = String(await page.locator('html').getAttribute('data-map-layers') || '').split(',')
      return ids.indexOf('parcels-line') < ids.indexOf('basemap-place-label')
        && ids.indexOf('path-live-stroke') < ids.indexOf('basemap-place-label')
        && ids.indexOf('leads-map-glow') > ids.indexOf('basemap-poi-label')
        && ids.indexOf('parcels-selected-line') > ids.indexOf('basemap-poi-label')
        && ids.includes('parcels-casing')
    }).toBe(true)

    await expect(page.locator('.maplibregl-ctrl-attrib')).toHaveCount(0)
    await expect(page.locator('.maplibregl-ctrl-logo')).toHaveCount(0)
  })
})
