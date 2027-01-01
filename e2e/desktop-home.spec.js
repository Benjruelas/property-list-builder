import { test, expect } from '@playwright/test'
import { installAppMocks } from './helpers/mockApi.js'
import { OWNER } from './helpers/users.js'
import { isDesktopProject, waitForAppShell } from './helpers/app.js'

const NAV_LABELS = [
  'Home',
  'Map',
  'Lists',
  'Leads',
  'Deals',
  'Tasks',
  'Schedule',
  'Quotes',
  'Forms',
  'Reports',
  'Paths',
  'Outreach',
  'Activity',
  'Team',
  'Settings',
]

test.describe('desktop Home and sidebar', () => {
  test('renders Home and sidebar icons', async ({ page }, testInfo) => {
    test.skip(!isDesktopProject(testInfo), 'desktop shell only')
    await installAppMocks(page, { user: OWNER })
    await page.goto('/')
    await waitForAppShell(page)

    await expect(page.locator('html')).toHaveAttribute('data-desktop-shell', '1')
    await expect(page.getByRole('main', { name: 'Home' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()

    const nav = page.getByRole('navigation', { name: 'App' })
    await expect(nav).toBeVisible()
    for (const label of NAV_LABELS) {
      const item = nav.getByRole('button', { name: label, exact: true })
      await expect(item).toBeVisible()
      await expect(item.locator('svg')).toHaveCount(1)
    }
  })
})
