import { test, expect } from '@playwright/test'
import { createMockStore, installAppMocks } from './helpers/mockApi.js'
import { OWNER, RESTRICTED } from './helpers/users.js'
import { isDesktopProject, isPhoneProject, openDesktopNav, openOffice, waitForAppShell } from './helpers/app.js'

const DEAL_PIPELINE = {
  id: 'pipe-e2e',
  title: 'Sales',
  ownerId: OWNER.uid,
  ownerEmail: OWNER.email,
  visibility: 'team',
  teamId: 'team-e2e',
  columns: [
    { id: 'open', name: 'Open' },
    { id: 'closed', name: 'Won' },
  ],
  deals: [
    {
      id: 'deal-e2e',
      title: 'Roof replacement',
      status: 'open',
      leadId: 'lead-e2e',
      payments: [{ id: 'pay-1', name: 'Deposit', amount: 12500, settled: false }],
      costs: [],
    },
  ],
  leads: [],
}

async function openDeals(page, testInfo) {
  if (isDesktopProject(testInfo)) {
    await openDesktopNav(page, 'Deals')
    return
  }
  await openOffice(page)
  await page.getByRole('dialog', { name: 'Office' }).getByRole('button', { name: 'Deals' }).click()
}

test.describe('role gating', () => {
  test('owner sees Quotes, Forms, and Outreach', async ({ page }, testInfo) => {
    await installAppMocks(page, { user: OWNER })
    await page.goto('/')
    await waitForAppShell(page)

    if (isPhoneProject(testInfo)) {
      await openOffice(page)
      const office = page.getByRole('dialog', { name: 'Office' })
      await expect(office.getByRole('button', { name: 'Quotes' })).toBeVisible()
      await expect(office.getByRole('button', { name: 'Forms' })).toBeVisible()
      await expect(office.getByRole('button', { name: 'Outreach' })).toBeVisible()
      return
    }

    const nav = page.getByRole('navigation', { name: 'App' })
    await expect(nav.getByRole('button', { name: 'Quotes' })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Forms' })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Outreach' })).toBeVisible()
  })

  test('restricted member cannot see Quotes, Forms, or Outreach', async ({ page }, testInfo) => {
    await installAppMocks(page, { user: RESTRICTED })
    await page.goto('/')
    await waitForAppShell(page)

    if (isPhoneProject(testInfo)) {
      await openOffice(page)
      const office = page.getByRole('dialog', { name: 'Office' })
      await expect(office.getByRole('button', { name: 'Leads' })).toBeVisible()
      await expect(office.getByRole('button', { name: 'Quotes' })).toHaveCount(0)
      await expect(office.getByRole('button', { name: 'Forms' })).toHaveCount(0)
      await expect(office.getByRole('button', { name: 'Outreach' })).toHaveCount(0)
      return
    }

    const nav = page.getByRole('navigation', { name: 'App' })
    await expect(nav.getByRole('button', { name: 'Leads' })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Quotes' })).toHaveCount(0)
    await expect(nav.getByRole('button', { name: 'Forms' })).toHaveCount(0)
    await expect(nav.getByRole('button', { name: 'Outreach' })).toHaveCount(0)
    await expect(page.locator('[data-home-card="quotes"]')).toHaveCount(0)
  })

  test('restricted member cannot see deal amounts', async ({ page }, testInfo) => {
    await installAppMocks(page, {
      user: RESTRICTED,
      store: createMockStore(RESTRICTED, { pipelines: [DEAL_PIPELINE] }),
    })
    await page.goto('/')
    await waitForAppShell(page)
    await openDeals(page, testInfo)

    await expect(page.getByRole('button', { name: /Roof replacement/ }).first()).toBeVisible()
    await expect(page.locator('.deals-panel').getByText('$12,500')).toHaveCount(0)
    await expect(page.locator('.deals-panel').getByTitle('Profit (payments − costs)')).toHaveCount(0)
  })

  test('owner can see deal amounts', async ({ page }, testInfo) => {
    await installAppMocks(page, {
      user: OWNER,
      store: createMockStore(OWNER, { pipelines: [DEAL_PIPELINE] }),
    })
    await page.goto('/')
    await waitForAppShell(page)
    await openDeals(page, testInfo)

    await expect(page.getByRole('button', { name: /Roof replacement/ }).first()).toBeVisible()
    await expect(page.locator('.deals-panel').getByText('$12,500').first()).toBeVisible()
  })
})
