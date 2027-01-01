import { test, expect } from '@playwright/test'
import { createMockStore, installAppMocks } from './helpers/mockApi.js'
import { OWNER } from './helpers/users.js'
import { isDesktopProject, openDesktopNav, openOffice, waitForAppShell } from './helpers/app.js'

const LEAD = {
  id: 'lead-share-e2e',
  firstName: 'Share',
  lastName: 'Lead',
  status: 'new',
  ownerId: OWNER.uid,
  ownerEmail: OWNER.email,
  visibility: 'private',
}

test.describe('share-link revoke UI', () => {
  test('creates a share link and revokes it', async ({ page }, testInfo) => {
    const store = createMockStore(OWNER, { leads: [LEAD] })
    await installAppMocks(page, { user: OWNER, store })
    await page.goto('/')
    await waitForAppShell(page)

    if (isDesktopProject(testInfo)) {
      await openDesktopNav(page, 'Leads')
    } else {
      await openOffice(page)
      await page.getByRole('dialog', { name: 'Office' }).getByRole('button', { name: 'Leads' }).click()
    }

    await page.getByRole('button', { name: 'Share Lead' }).click()
    await page.getByRole('button', { name: 'Options', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Share via text/email' }).click()

    const dialog = page.locator('[data-send-resource-share-dialog]')
    await expect(dialog.getByRole('heading', { name: 'Share lead' })).toBeVisible()
    await dialog.getByRole('button', { name: 'Copy link' }).click()
    await expect(dialog.getByRole('button', { name: 'Revoke link' })).toBeVisible()
    await dialog.getByRole('button', { name: 'Revoke link' }).click()
    await expect(page.getByText('Share link revoked')).toBeVisible()
    expect(store.revokedTokens).toContain('e2e-share-token')
  })
})
