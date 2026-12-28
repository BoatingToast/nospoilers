import { test, expect } from '@playwright/test'
import { gotoHydrated, mockSignedOutSession } from './support/session'

test('public film blog supports category links, search and reading without a session', async ({ page }) => {
  await mockSignedOutSession(page)
  await gotoHydrated(page, '/blog')
  await expect(page.getByRole('heading', { level: 1, name: 'Film blog' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Post categories' }).getByRole('link', { name: 'Film review' }).click()
  await expect(page.getByRole('heading', { name: /Before Sunrise/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /One location/ })).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Search posts' }).fill('no movie under this name')
  await page.getByRole('button', { name: 'Search blog' }).click()
  await expect(page.getByRole('heading', { name: 'No posts found' })).toBeVisible()
  await page.getByRole('link', { name: /Clear search/ }).click()
  await page.getByRole('link', { name: /Before Sunrise/ }).first().click()
  await expect(page.locator('article').getByRole('link', { name: /Explore Before Sunrise/ })).toHaveAttribute('href', '/movie/76')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
