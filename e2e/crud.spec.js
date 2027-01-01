import { test, expect } from '@playwright/test'
import { createMockStore, installAppMocks } from './helpers/mockApi.js'
import { OWNER } from './helpers/users.js'
import { isDesktopProject, openDesktopNav, openOffice, waitForAppShell } from './helpers/app.js'

async function openSection(page, testInfo, label) {
  if (isDesktopProject(testInfo)) {
    await openDesktopNav(page, label)
    return
  }
  await openOffice(page)
  await page.getByRole('dialog', { name: 'Office' }).getByRole('button', { name: label }).click()
}

test.describe('create and delete CRM records', () => {
  test('creates and deletes a lead', async ({ page }, testInfo) => {
    const store = createMockStore(OWNER)
    await installAppMocks(page, { user: OWNER, store })
    await page.goto('/')
    await waitForAppShell(page)
    await openSection(page, testInfo, 'Leads')

    await page.getByTitle('Create lead').click()
    await expect(page.getByTitle('Create Lead', { exact: true })).toBeVisible()
    await page.locator('.create-lead-form label', { hasText: 'First Name' }).locator('..').locator('input').fill('Pat')
    await page.locator('.create-lead-form label', { hasText: 'Last Name' }).locator('..').locator('input').fill('Ng')
    await page.getByRole('button', { name: 'Create Lead', exact: true }).click()
    await expect(page.getByRole('button', { name: /Pat Ng/ }).first()).toBeVisible()

    await page.getByRole('button', { name: /Pat Ng/ }).first().click()
    await page.getByRole('button', { name: 'Options', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Delete lead' }).click()
    await page.locator('[data-confirm-dialog]').getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByRole('button', { name: /Pat Ng/ })).toHaveCount(0)
    expect(store.leads).toHaveLength(0)
  })

  test('creates and deletes a list', async ({ page }, testInfo) => {
    const store = createMockStore(OWNER)
    await installAppMocks(page, { user: OWNER, store })
    await page.goto('/')
    await waitForAppShell(page)
    await openSection(page, testInfo, 'Lists')

    await page.getByTitle('Create new list').click()
    await expect(page.getByTitle('Create List', { exact: true })).toBeVisible()
    await page.getByPlaceholder('e.g. North Dallas prospects').fill('E2E Prospects')
    await page.getByRole('button', { name: 'Create List' }).click()
    await expect(page.getByRole('button', { name: /E2E Prospects/ }).first()).toBeVisible()

    await page.getByRole('button', { name: 'Options for E2E Prospects', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Delete list' }).click()
    await page.locator('[data-confirm-dialog]').getByRole('button', { name: 'Confirm' }).click()
    await expect(page.getByRole('button', { name: /E2E Prospects/ })).toHaveCount(0)
    expect(store.lists).toHaveLength(0)
  })

  test('creates and deletes a quote', async ({ page }, testInfo) => {
    const store = createMockStore(OWNER, {
      leads: [{
        id: 'lead-quote-e2e',
        firstName: 'Quote',
        lastName: 'Client',
        status: 'new',
        ownerId: OWNER.uid,
        ownerEmail: OWNER.email,
        visibility: 'private',
      }],
    })
    await installAppMocks(page, { user: OWNER, store })
    await page.goto('/')
    await waitForAppShell(page)
    await openSection(page, testInfo, 'Quotes')

    await page.getByTitle('Create quote').click()
    await expect(page.getByTitle('New quote', { exact: true })).toBeVisible()
    await page.locator('label', { hasText: 'Quote title' }).locator('input').fill('E2E Roof Quote')
    await page.getByRole('button', { name: 'Quote Client' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('E2E Roof Quote').first()).toBeVisible()

    await page.getByRole('button', { name: 'Options for E2E Roof Quote', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(page.getByRole('button', { name: 'Options for E2E Roof Quote', exact: true })).toHaveCount(0)
    expect(store.quotes).toHaveLength(0)
  })
})
