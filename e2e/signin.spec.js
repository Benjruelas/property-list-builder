import { test, expect } from '@playwright/test'
import { installAppMocks } from './helpers/mockApi.js'
import { isDesktopProject, isPhoneProject, openOffice, waitForAppShell } from './helpers/app.js'

test.describe('sign-in shell', () => {
  test('loads the signed-out shell and Sign In dialog', async ({ page }, testInfo) => {
    await installAppMocks(page, { user: null })
    await page.goto('/')
    await waitForAppShell(page)

    if (isDesktopProject(testInfo)) {
      await expect(page.getByRole('main', { name: 'Home' })).toBeVisible()
      await page.getByRole('button', { name: 'Sign in' }).first().click()
    } else if (isPhoneProject(testInfo)) {
      await openOffice(page)
      await page.getByRole('button', { name: 'Sign In' }).click()
    }

    const dialog = page.getByRole('dialog').filter({ hasText: 'Sign In' })
    await expect(dialog.getByRole('heading', { name: 'Sign In' })).toBeVisible()
    await expect(dialog.locator('#email')).toBeVisible()
    await expect(dialog.locator('#password')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()
  })
})
