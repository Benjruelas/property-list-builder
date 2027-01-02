import { test, expect } from '@playwright/test'
import { installAppMocks } from './helpers/mockApi.js'
import { OWNER } from './helpers/users.js'
import { isDesktopProject, isPhoneProject, openDesktopNav, openOffice } from './helpers/app.js'

async function installChromeSampler(page) {
  await page.addInitScript(() => {
    window.__ksChromeSync = { samples: [], mismatch: false }
    const visible = (selector) => {
      const el = document.querySelector(selector)
      if (!el) return false
      let node = el
      while (node && node.nodeType === 1) {
        const style = getComputedStyle(node)
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.05) return false
        node = node.parentElement
      }
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    }
    const tick = () => {
      const actionBar = visible('.map-controls-stack')
      const office = visible('.map-office-btn')
      window.__ksChromeSync.samples.push({ actionBar, office, t: performance.now() })
      if (actionBar !== office) window.__ksChromeSync.mismatch = true
      if (window.__ksChromeSync.samples.length < 2400) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

async function chromeVisibility(page) {
  return page.evaluate(() => {
    const visible = (selector) => {
      const el = document.querySelector(selector)
      if (!el) return false
      let node = el
      while (node && node.nodeType === 1) {
        const style = getComputedStyle(node)
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.05) return false
        node = node.parentElement
      }
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    }
    return {
      actionBar: visible('.map-controls-stack'),
      office: visible('.map-office-btn'),
    }
  })
}

test.describe('phone map chrome sync', () => {
  test('shows the action bar and Office button in the same state', async ({ page }, testInfo) => {
    test.skip(!isPhoneProject(testInfo), 'phone map chrome')

    await installAppMocks(page, { user: OWNER })
    await installChromeSampler(page)
    await page.goto('/')

    await expect.poll(async () => chromeVisibility(page), { timeout: 25_000 }).toEqual({
      actionBar: true,
      office: true,
    })

    const sync = await page.evaluate(() => window.__ksChromeSync)
    const firstVisible = sync.samples.find((sample) => sample.actionBar || sample.office)
    expect(firstVisible).toBeTruthy()
    expect(firstVisible.actionBar).toBe(true)
    expect(firstVisible.office).toBe(true)
    const untilFirstVisible = sync.samples.slice(0, sync.samples.indexOf(firstVisible) + 1)
    expect(untilFirstVisible.every((sample) => sample.actionBar === sample.office)).toBe(true)

    await openOffice(page)
    await expect.poll(async () => chromeVisibility(page)).toEqual({ actionBar: false, office: false })
    await page.getByRole('dialog', { name: 'Office' }).getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    await settings.getByRole('button', { name: 'Map', exact: true }).click()
    await settings.getByRole('button', { name: 'Street', exact: true }).click()
    await settings.getByRole('button', { name: 'Appearance', exact: true }).click()
    await settings.getByRole('button', { name: 'Light', exact: true }).click()
    await settings.getByTitle('Back').click()

    await expect.poll(async () => chromeVisibility(page)).toEqual({ actionBar: true, office: true })
    const after = await page.evaluate(() => window.__ksChromeSync)
    expect(after.samples.filter((sample) => sample.actionBar !== sample.office)).toEqual([])
  })

  test('keeps chrome paired when Office opens before login', async ({ page }, testInfo) => {
    test.skip(!isPhoneProject(testInfo), 'phone map chrome')
    await installAppMocks(page, { user: null })
    await installChromeSampler(page)
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Office' })).toBeVisible({ timeout: 25_000 })
    await openOffice(page)
    await expect.poll(async () => chromeVisibility(page)).toEqual({ actionBar: false, office: false })
    const sync = await page.evaluate(() => window.__ksChromeSync)
    expect(sync.samples.filter((sample) => sample.actionBar !== sample.office)).toEqual([])
  })

  test('does not change desktop map chrome', async ({ page }, testInfo) => {
    test.skip(!isDesktopProject(testInfo), 'desktop shell')
    await installAppMocks(page, { user: OWNER })
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'App' })).toBeVisible({ timeout: 25_000 })
    await openDesktopNav(page, 'Map')
    await expect(page.locator('.map-controls-stack')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Office' })).toHaveCount(0)
  })
})
