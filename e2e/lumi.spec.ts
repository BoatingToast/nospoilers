import { expect, test } from '@playwright/test'
import { gotoHydrated, mockMemberSession, mockSignedOutSession } from './support/session'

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
    user: { id: 'lumi-test', hasProAccess: false }, expires: '2099-01-01T00:00:00.000Z',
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

test('Lumi separates the current watchlist search from saved preferences', async ({ page }) => {
  await mockMemberSession(page)
  let saved: string[] = []
  await page.route('**/api/lumi/memory', route => {
    if (route.request().method() === 'POST') {
      const { key, action } = route.request().postDataJSON()
      saved = action === 'save' ? [key] : []
    }
    return route.fulfill({ json: saved })
  })
  const brief = { watchlist: true, limit: 120, tastes: ['comedy'] }
  await page.route('**/api/lumi', route => {
    const { text, brief: prior } = route.request().postDataJSON()
    const followUp = text === 'Something lighter'
    if (followUp) expect(prior).toEqual(brief)
    return route.fulfill({ json: {
      content: followUp ? 'Lighter options' : 'From your watchlist',
      changes: followUp ? ['-intensity'] : ['comedy'], brief,
      films: [{ id: followUp ? 105 : 603, title: followUp ? 'Back to the Future' : 'The Matrix', year: 1999 }],
    } })
  })
  await gotoHydrated(page, '/pro')
  const launch = page.getByRole('button', { name: /Ask Lumi/ })
  await launch.click()
  const field = page.getByRole('textbox', { name: 'Message Lumi' })
  await field.fill('Comedy from my watchlist under two hours')
  await field.press('Enter')
  await expect(page.getByText('From your watchlist', { exact: true })).toBeVisible()
  expect(saved).toEqual([])
  await field.fill('Something lighter')
  await field.press('Enter')
  await page.getByRole('button', { name: /Remember.*Less intensity/ }).click()
  await expect(page.getByRole('button', { name: /Taste memory 1/ })).toBeVisible()
  expect(saved).toEqual(['-intensity'])
  await page.getByRole('button', { name: 'Clear conversation' }).click()
  await page.reload()
  await launch.click()
  await page.getByRole('button', { name: /Taste memory 1/ }).click()
  await page.getByRole('button', { name: 'Reverse Less intensity' }).click()
  await page.getByRole('button', { name: 'Forget More intensity' }).click()
  await expect(page.getByRole('button', { name: 'Forget More intensity' })).toHaveCount(0)
  expect(saved).toEqual([])
})

test('Lumi previews an account write and sends only the confirmed proposal ID', async ({ page }) => {
  await mockMemberSession(page)
  await page.route('**/api/lumi/memory', route => route.fulfill({ json: [] }))
  const films = [{ id: 603, title: 'The Matrix', year: 1999 }]
  const actions: unknown[] = []
  await page.route('**/api/lumi', route => {
    const { text, previous } = route.request().postDataJSON()
    if (text === 'My watchlist') return route.fulfill({ json: { content: 'My queue', films } })
    expect(previous).toEqual([603])
    return route.fulfill({ json: { content: 'Review this change', films, proposal: {
      id: 'private-preview', summary: 'Mark as watched', destination: '/watchlist',
    } } })
  })
  await page.route('**/api/lumi/confirm', route => {
    actions.push(route.request().postDataJSON())
    return route.fulfill({ json: { content: 'Updated The Matrix', href: '/watchlist' } })
  })
  await gotoHydrated(page, '/pro')
  await page.getByRole('button', { name: /Ask Lumi/ }).click()
  await page.getByRole('button', { name: 'My watchlist', exact: true }).click()
  await expect(page.getByText('My queue', { exact: true })).toBeVisible()
  const field = page.getByRole('textbox', { name: 'Message Lumi' })
  await field.fill('Mark #1 watched')
  await field.press('Enter')
  const confirm = page.getByRole('button', { name: 'Confirm change' })
  await expect(confirm).toBeVisible()
  expect(actions).toEqual([])
  await confirm.click()
  await expect(page.getByText('Updated The Matrix', { exact: true })).toBeVisible()
  expect(actions).toEqual([{ id: 'private-preview', action: 'confirm' }])
  await expect(confirm).toHaveCount(0)
  await expect(page.getByRole('link', { name: /View changes/ })).toHaveAttribute('href', '/watchlist')
})

test('daily tracking and filmmaker research are separate explicit choices', async ({ page }) => {
  await mockMemberSession(page)
  let enrolled = false
  let tracked = false
  const feedback: unknown[] = []
  await page.route('**/api/lumi/memory', route => route.fulfill({ json: [] }))
  await page.route('**/api/lumi/research', route => {
    if (route.request().method() === 'POST') enrolled = route.request().postDataJSON().enabled
    return route.fulfill({ json: { since: enrolled ? '2027-01-01' : null, labels: [] } })
  })
  await page.route('**/api/lumi', route => route.fulfill({ json: {
    content: 'My picks for you', brief: { tastes: ['sci-fi'], limit: 150 },
    films: [{ id: 603, title: 'The Matrix', year: 1999 }],
  } }))
  await page.route('**/api/lumi/radar', route => {
    const body = route.request().postDataJSON()
    expect(body).toEqual({ action: 'save', brief: { tastes: ['sci-fi'], limit: 150 }, seen: [603] })
    tracked = true
    return route.fulfill({ json: { state: 'saved' } })
  })
  await page.route('**/api/lumi/feedback', route => {
    feedback.push(route.request().postDataJSON())
    return route.fulfill({ json: { feedback: 'liked' } })
  })
  await gotoHydrated(page, '/pro')
  await page.getByRole('button', { name: /Ask Lumi/ }).click()
  const field = page.getByRole('textbox', { name: 'Message Lumi' })
  await field.fill('Give me sci-fi under 150 minutes')
  await field.press('Enter')
  await page.getByRole('button', { name: 'More like this', exact: true }).click()
  await expect(page.getByRole('button', { name: /More like this/, pressed: true })).toBeVisible()
  expect(feedback).toEqual([{ id: 603, like: true }])
  expect(tracked).toBe(false)
  await field.fill('Track this daily')
  await field.press('Enter')
  await expect(page.getByText(/Review your search below/)).toBeVisible()
  expect(tracked).toBe(false)
  await page.getByRole('button', { name: 'Track daily' }).click()
  await expect(page.getByRole('link', { name: /Tracking daily/ })).toHaveAttribute('href', '/discover#lumi-radar')
  expect(tracked).toBe(true)
  expect(enrolled).toBe(false)
  await page.getByRole('button', { name: /Taste memory/ }).click()
  await page.getByRole('button', { name: 'Opt in to research' }).click()
  const withdraw = page.getByRole('button', { name: 'Stop sharing and delete my labels' })
  await expect(withdraw).toBeVisible()
  expect(enrolled).toBe(true)
  await withdraw.click()
  await expect(page.getByRole('button', { name: 'Opt in to research' })).toBeVisible()
  expect(enrolled).toBe(false)
})

test('Taste Twin stays inside the large Lumi widget and preserves the draft', async ({ page }) => {
  await mockSignedOutSession(page)
  await gotoHydrated(page, '/pro')
  await page.getByRole('button', { name: /Ask Lumi/ }).click()
  const panel = page.getByRole('dialog', { name: /assistant/ })
  const field = panel.getByRole('textbox', { name: 'Message Lumi' })
  await field.fill('After dinner')
  await panel.getByRole('button', { name: 'Taste Twin' }).click()
  await expect(panel.getByText(/Sample watchlist/)).toBeVisible()
  const bounds = await panel.boundingBox()
  const viewport = page.viewportSize()!
  expect(bounds!.width).toBeGreaterThanOrEqual(Math.min(700, viewport.width - 34))
  expect(bounds!.height).toBeGreaterThanOrEqual(Math.min(800, viewport.height - 52))
  await panel.getByRole('slider').fill('60')
  await expect(panel.getByText(/No eligible films/)).toBeVisible()
  await panel.getByRole('slider').fill('120')
  await expect(panel.getByRole('link', { name: /↗/ })).toBeVisible()
  await panel.getByRole('button', { name: /Back to chat|← Chat/ }).click()
  await expect(field).toHaveValue('After dinner')
  await expect(page).toHaveURL(/\/pro$/)
})
