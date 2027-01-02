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

test.describe('street route casings', () => {
  test('mounts route casing layers under the stroke and labels with no console errors', async ({ page }, testInfo) => {
    test.skip(!isPhoneProject(testInfo) && !isDesktopProject(testInfo), 'map shell')

    const errors = []
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return
      const text = msg.text()
      errors.push(text)
      void Promise.all(msg.args().map((arg) => arg.jsonValue().catch(() => null))).then((values) => {
        const detail = values.filter(Boolean).map((value) => (
          typeof value === 'string' ? value : JSON.stringify(value)
        )).join(' ')
        if (detail && detail !== text) errors.push(detail)
      })
    })
    page.on('pageerror', (err) => errors.push(String(err?.message || err)))

    await installAppMocks(page, { user: OWNER })
    await page.addInitScript(() => {
      window.__ksConsoleErrors = []
      const record = (args) => {
        window.__ksConsoleErrors.push(args.map((arg) => {
          if (arg && typeof arg === 'object' && arg.message) return String(arg.message)
          return String(arg)
        }).join(' '))
      }
      const origError = console.error.bind(console)
      console.error = (...args) => {
        record(args)
        origError(...args)
      }
    })
    await stubBasemap(page)
    await page.goto('/')
    if (isDesktopProject(testInfo)) {
      await expect(page.getByRole('navigation', { name: 'App' })).toBeVisible({ timeout: 25_000 })
      await openDesktopNav(page, 'Map')
    } else {
      await expect(page.getByRole('button', { name: 'Office' })).toBeVisible({ timeout: 25_000 })
    }

    const settings = await openMapSettings(page, testInfo)
    await settings.getByRole('button', { name: 'Street', exact: true }).click()
    await settings.getByTitle('Back').click()

    await expect.poll(async () => page.evaluate(() => {
      const map = window.__ksMap
      if (!map?.getLayer) return false
      return Boolean(
        map.getLayer('path-live-casing')
        && map.getLayer('path-live-casing-inner')
        && map.getLayer('path-live-stroke')
        && map.getLayer('basemap-place-label'),
      )
    }), { timeout: 20_000 }).toBe(true)

    const order = await page.evaluate(() => {
      const ids = (window.__ksMap.getStyle()?.layers || []).map((layer) => layer.id)
      return {
        casing: ids.indexOf('path-live-casing'),
        inner: ids.indexOf('path-live-casing-inner'),
        stroke: ids.indexOf('path-live-stroke'),
        label: ids.indexOf('basemap-place-label'),
      }
    })
    expect(order.casing).toBeGreaterThan(-1)
    expect(order.casing).toBeLessThan(order.inner)
    expect(order.inner).toBeLessThan(order.stroke)
    expect(order.stroke).toBeLessThan(order.label)

    const casingErrors = errors.filter((text) => (
      /does not have a source|path-live-casing|paths-saved-casing|team-live-paths-casing/i.test(text)
    ))
    expect(casingErrors).toEqual([])
    const recorded = await page.evaluate(() => window.__ksConsoleErrors || [])
    const unexpected = [...errors, ...recorded].filter((text) => (
      text
      && text !== 'Error'
      && !/Failed to load resource|net::ERR_|ERR_FAILED|Firebase|auth\/|ECONNREFUSED|team-live-paths|Unable to parse the tile|\{"name":"Error"\}/i.test(text)
    ))
    expect(unexpected).toEqual([])
  })
})
