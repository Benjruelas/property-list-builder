import { test, expect } from '@playwright/test'
import { installAppMocks } from './helpers/mockApi.js'
import { OWNER } from './helpers/users.js'
import { isDesktopProject, isPhoneProject, openDesktopNav, openOffice } from './helpers/app.js'
import { buildParcelVectorTile } from './helpers/parcelTile.js'

async function stubBasemap(page) {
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
  const tile = buildParcelVectorTile()
  await page.route('**/api/tiles**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/vnd.mapbox-vector-tile',
      body: tile,
    })
  })
}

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

test.describe('parcel selection across map type', () => {
  test('keeps the selected parcel after switching map type in Settings', async ({ page }, testInfo) => {
    test.skip(!isPhoneProject(testInfo) && !isDesktopProject(testInfo), 'map shell')

    await installAppMocks(page, { user: OWNER })
    await stubBasemap(page)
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
    }, { timeout: 20_000 }).toContain('parcels-fill')
    await expect.poll(async () => page.evaluate(() => {
      const map = window.__ksMap
      if (!map?.queryRenderedFeatures) return 0
      try {
        return map.queryRenderedFeatures({ layers: ['parcels-fill', 'parcels-fill-parcels'] }).length
      } catch {
        return 0
      }
    }), { timeout: 20_000 }).toBeGreaterThan(0)

    const canvas = page.locator('.maplibregl-canvas')
    await expect(canvas).toBeVisible()
    const box = await canvas.boundingBox()
    await expect(async () => {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await expect(page.locator('.parcel-popup-card')).toBeVisible({ timeout: 3_000 })
    }).toPass({ timeout: 15_000 })
    await expect.poll(async () => page.locator('html').getAttribute('data-clicked-parcel')).toBe('e2e-parcel-1')

    const settings = await openMapSettings(page, testInfo)
    await expect.poll(async () => page.locator('html').getAttribute('data-clicked-parcel')).toBe('e2e-parcel-1')
    await settings.getByRole('button', { name: 'Street', exact: true }).click()
    await expect.poll(async () => page.locator('html').getAttribute('data-clicked-parcel')).toBe('e2e-parcel-1')
    await settings.getByTitle('Back').click()

    await expect.poll(async () => {
      const raw = await page.locator('html').getAttribute('data-map-layers')
      return String(raw || '').includes('basemap-street-label')
    }).toBe(true)
    await expect.poll(async () => page.locator('html').getAttribute('data-clicked-parcel')).toBe('e2e-parcel-1')
    await expect(page.locator('.parcel-popup-card')).toBeVisible()
  })
})
