import { test, expect } from '@playwright/test'
import { installAppMocks } from './helpers/mockApi.js'
import { OWNER } from './helpers/users.js'
import { isDesktopProject, openDesktopNav, openOffice, waitForAppShell } from './helpers/app.js'

async function openSettings(page, testInfo) {
  if (isDesktopProject(testInfo)) {
    await openDesktopNav(page, 'Settings')
    return
  }
  await openOffice(page)
  await page.getByRole('dialog', { name: 'Office' }).getByRole('button', { name: 'Settings' }).click()
}

async function openMapSettings(page, testInfo) {
  await openSettings(page, testInfo)
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()
  await settings.getByRole('button', { name: 'Map', exact: true }).click()
  return settings
}

test.describe('default map type', () => {
  test('selects satellite when storage has no map style', async ({ page }, testInfo) => {
    await installAppMocks(page, { user: OWNER })
    await page.goto('/')
    await waitForAppShell(page)
    const settings = await openMapSettings(page, testInfo)

    const satellite = settings.getByRole('button', { name: 'Satellite', exact: true })
    await expect(satellite).toBeVisible()
    await expect(satellite).toHaveClass(/seg-active/)
    await expect(settings.getByRole('button', { name: 'Street', exact: true })).not.toHaveClass(/seg-active/)
  })

  test('does not switch to street when Google tiles return 403', async ({ page }, testInfo) => {
    const openFreeMapRequests = []
    page.on('request', (request) => {
      if (request.url().includes('openfreemap.org')) openFreeMapRequests.push(request.url())
    })

    await installAppMocks(page, { user: OWNER })
    await page.route('**/api/google-tiles-session**', async (route) => {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'forbidden' }),
      })
    })

    await page.goto('/')
    await waitForAppShell(page)
    const settings = await openMapSettings(page, testInfo)

    await expect(settings.getByRole('button', { name: 'Satellite', exact: true })).toHaveClass(/seg-active/)
    expect(openFreeMapRequests).toEqual([])
  })
})
