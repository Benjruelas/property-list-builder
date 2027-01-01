import { expect } from '@playwright/test'

export async function waitForAppShell(page) {
  await expect(page.locator('#root')).not.toBeEmpty({ timeout: 25_000 })
  await expect(page.locator('.app-loading-screen--visible')).toHaveCount(0, { timeout: 25_000 })
}

export async function openOffice(page) {
  await page.getByRole('button', { name: 'Office' }).click()
  await expect(page.getByRole('dialog', { name: 'Office' })).toBeVisible()
}

export async function openDesktopNav(page, label) {
  await page.getByRole('navigation', { name: 'App' }).getByRole('button', { name: label, exact: true }).click()
}

export function isPhoneProject(testInfo) {
  return String(testInfo.project.name).includes('phone')
}

export function isDesktopProject(testInfo) {
  return String(testInfo.project.name).includes('desktop')
}
