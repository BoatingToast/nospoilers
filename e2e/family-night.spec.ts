import { expect, test } from '@playwright/test'
import { gotoHydrated, mockSignedOutSession } from './support/session'

test('family filters combine, reset and stay in the viewport', async ({ page }) => {
  await mockSignedOutSession(page)
  await gotoHydrated(page, '/discover')
  const shelf = page.locator('section[aria-labelledby="family-night"]')
  await expect(shelf.getByRole('listitem')).toHaveCount(7)
  await shelf.getByRole('button', { name: /Scary/ }).click()
  await expect(shelf.getByRole('listitem')).toHaveCount(1)
  await shelf.getByRole('button', { name: /Fighting/ }).click()
  await expect(shelf.getByRole('listitem')).toHaveCount(0)
  await shelf.getByRole('button', { name: /clear filters/i }).click()
  await expect(shelf.getByRole('listitem')).toHaveCount(7)
  expect(await shelf.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})
