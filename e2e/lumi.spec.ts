import { expect, test } from '@playwright/test'
import { gotoHydrated, mockSignedOutSession } from './support/session'

test('Lumi keeps picks across pages and can clear the chat', async ({ page }) => {
  await mockSignedOutSession(page)
  await gotoHydrated(page, '/pro')
  const launcher = page.getByRole('button', { name: /Ask Lumi/ })
  await launcher.click()
  const panel = page.getByRole('dialog', { name: 'NoSpoilers assistant' })
  const field = panel.getByRole('textbox', { name: 'Message Lumi' })
  await expect(field).toBeFocused()
  await field.fill('Something cozy under 90 minutes')
  await field.press('Enter')
  const movie = panel.getByRole('link', { name: /My Neighbor Totoro/ })
  await expect(movie).toHaveAttribute('href', '/movie/8392')
  await field.press('Escape')
  await expect(launcher).toBeFocused()
  await page.goto('/find')
  await launcher.click()
  await expect(movie).toBeVisible()
  await panel.getByRole('button', { name: 'Clear conversation' }).click()
  await expect(movie).toHaveCount(0)
})

test('Lumi keeps context for a follow-up in live chat', async ({ page }) => {
  await page.route('**/api/auth/session', route => route.fulfill({ json: {
    user: { id: 'lumi-test', hasProAccess: true }, expires: '2099-01-01T00:00:00.000Z',
  } }))
  await page.route('**/api/pro/concierge', route => {
    const { messages } = route.request().postDataJSON()
    const message = messages.length === 1 ? 'Try a comedy.' : 'Try a short comedy.'
    return route.fulfill({ json: { message } })
  })
  await gotoHydrated(page, '/pro')
  await page.getByRole('button', { name: /Ask Lumi/ }).click()
  const field = page.getByRole('textbox', { name: 'Message Lumi' })
  await field.fill('Something light')
  await field.press('Enter')
  await expect(page.getByText('Try a comedy.', { exact: true })).toBeVisible()
  await field.fill('Make it short')
  await field.press('Enter')
  await expect(page.getByText('Try a short comedy.', { exact: true })).toBeVisible()
})
