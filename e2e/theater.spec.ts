import { expect, test, type Page } from '@playwright/test'
import { gotoHydrated, mockSignedOutSession } from './support/session'

test.beforeEach(async ({ page }) => {
  await mockSignedOutSession(page)
  await page.route('**/api/theater', route => route.fulfill({ json: { premieres: [], pendingRatingId: null } }))
})

test('spawns in the multiplex lobby and offers a screening room through showtimes', async ({ page }) => {
  await gotoHydrated(page, '/theater')
  await expect(page.getByRole('img', { name: /Walkable cinema lobby/ })).toBeVisible()
  await expect(page.getByText('8 screening rooms', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Move forward' })).toBeVisible()
  await page.getByRole('button', { name: 'Showtimes', exact: true }).click()
  await page.getByRole('link', { name: /Theater 01/ }).click()
  await expect(page.getByRole('img', { name: /First-person theater/ })).toBeVisible()
  await page.getByRole('button', { name: /Back to lobby|Lobby/, exact: false }).click()
  await expect(page.getByRole('img', { name: /Walkable cinema lobby/ })).toBeVisible()
})

test('arrow keys move through the lobby to a door and E enters its screening room', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.includes('mobile'), 'Keyboard walking is covered on desktop; mobile uses the visible controls.')
  const start = new Date()
  await page.clock.install({ time: start })
  await gotoHydrated(page, '/theater')
  const canvas = page.getByRole('img', { name: /Walkable cinema lobby/ })
  await expect(canvas).toBeVisible()
  await page.getByRole('button', { name: 'Dismiss walking instructions' }).click()
  await canvas.focus()
  // The lobby caps movement at 50 ms per frame, even on slow CI renderers.
  await page.clock.pauseAt(new Date(start.getTime() + 60_000))
  async function walk(key: string, frames: number) {
    await page.keyboard.down(key)
    for (let i = 0; i < frames; i++) await page.clock.fastForward(50)
    await page.keyboard.up(key)
  }
  await walk('ArrowUp', 24)
  await walk('ArrowLeft', 48)
  await page.clock.resume()
  await expect(page.getByRole('button', { name: /Enter theater/ })).toBeVisible()
  await page.keyboard.press('e')
  await expect(page.getByRole('img', { name: /First-person theater/ })).toBeVisible()
})

function roomFixture(owner = false, ended = false, rated = false) {
  return {
    premiere: { id: 'fixture', title: 'First Light', description: 'An independent short.', kind: 'film', startsAt: ended ? '2020-01-01T00:00:00Z' : '2099-01-01T00:00:00Z', endsAt: ended ? '2020-01-01T00:02:00Z' : '2099-01-01T00:02:00Z', durationSeconds: 120, capacity: 24, promoted: false, adCopy: null, status: ended ? 'ended' : 'upcoming', creatorName: 'Indie Creator', isOwner: owner, reservedSeats: 1 },
    serverNow: new Date().toISOString(), viewerId: owner ? 'creator' : 'viewer',
    participants: [{ userId: 'viewer', name: 'Avery', seat: 11, present: true, avatar: { skin: '#b76e52', suit: '#151d46', accent: '#9d7cff', accessory: 'halo', silhouette: 'classic' } }],
    mySeat: owner ? null : 11, myRating: rated ? 4 : null, ratingRequired: !owner && ended && !rated, pendingRatingId: !owner && ended && !rated ? 'fixture' : null,
    ratingSummary: owner ? { count: 0, average: null } : null,
  }
}

async function mockRoom(page: Page, owner = false) {
  await page.route('**/api/theater/fixture', route => route.fulfill({ json: route.request().method() === 'POST' ? { ok: true } : roomFixture(owner) }))
}

test('creators enter the overview and can switch to an audience seat', async ({ page }) => {
  await mockRoom(page, true)
  await gotoHydrated(page, '/theater/fixture?enter=1')
  await expect(page.getByRole('img', { name: /3D creator overview/ })).toBeVisible()
  await page.getByRole('button', { name: 'Try a seat', exact: true }).click()
  await expect(page.getByRole('img', { name: /First-person theater/ })).toBeVisible()
  await page.getByRole('button', { name: 'Show audience' }).click()
  await expect(page.getByRole('complementary', { name: 'Theater audience' }).getByText('Avery', { exact: true })).toBeVisible()
})

test('a required rating survives reload and Escape, then unlocks after submission', async ({ page }) => {
  let rated = false
  let failSubmission = true
  await page.route('**/api/theater/fixture', async route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      expect(body.action).toBe('feedback')
      expect(body.rating).toBe(4)
      if (failSubmission) { failSubmission = false; await route.fulfill({ status: 503, json: { error: 'Try submitting again.' } }); return }
      rated = true
      await route.fulfill({ json: { ok: true } })
      return
    }
    await route.fulfill({ json: roomFixture(false, true, rated) })
  })
  await gotoHydrated(page, '/theater/fixture')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await page.reload()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Send private feedback' })).toBeDisabled()
  await dialog.getByRole('radio', { name: '4 stars' }).check()
  await dialog.getByRole('button', { name: 'Send private feedback' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Try submitting again.')
  await dialog.getByRole('button', { name: 'Send private feedback' }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByText('Thank you for your 4-star rating.')).toBeVisible()
})

test('a labeled short opens its screening and the mood can be changed', async ({ page }) => {
  const now = Date.now()
  const premiere = {
    ...roomFixture().premiere, startsAt: new Date(now + 3600000).toISOString(),
    endsAt: new Date(now + 3720000).toISOString(), program: 'AI shorts',
    creatorUsername: 'indie', pitch: 'A quiet miniature in pastels.',
  }
  await page.route('**/api/theater', route => route.fulfill({ json: {
    serverNow: now, premieres: [premiere], following: [], pendingRatingId: null,
  } }))
  await mockRoom(page)
  await gotoHydrated(page, '/theater')
  await page.getByRole('button', { name: 'Showtimes', exact: true }).click()
  const lineup = page.locator('section').filter({ has: page.getByRole('heading', { name: /week in shorts/i }) }).last()
  await lineup.getByRole('button', { name: /Feel good/i }).click()
  await expect(lineup.getByText(/No seats available/)).toBeVisible()
  await lineup.getByRole('button', { name: /AI shorts/ }).click()
  await expect(lineup.getByText('Follow filmmaker →')).toHaveAttribute('href', '/profile/indie')
  await lineup.getByText(premiere.pitch).click()
  await expect(page).toHaveURL(/theater\/fixture/)
})

test('manual caption edits survive a failed save and can be retried without Mux', async ({ page }) => {
  await page.route('**/api/theater/uploads', route => route.fulfill({ json: {
    uploads: [{ id: 'sample', title: 'Example cut', description: '', mimeType: 'video/mp4' }],
  } }))
  await page.route('**/api/theater/uploads/sample', route => route.fulfill({ json: {
    url: '/test-preview.mp4', captions: null, pending: false, automatic: false,
  } }))
  await page.route('**/test-preview.mp4', route => route.fulfill({ status: 404 }))
  let attempts = 0
  const track = 'WEBVTT\n\n00:01.000 --> 00:03.000\n[Footsteps]'
  await page.route('**/api/theater/uploads/sample/captions', async route => {
    expect(route.request().postDataJSON()).toEqual({ action: 'save', text: track })
    attempts++
    if (attempts === 1) return route.fulfill({ status: 503, json: { error: 'Retry saving.' } })
    await route.fulfill({ json: { pending: false } })
  })
  await gotoHydrated(page, '/theater/new')
  await page.locator('select').first().selectOption('sample')
  await page.getByText(/English captions ·/).click()
  await expect(page.getByRole('button', { name: /Send to Mux/ })).toHaveCount(0)
  const editor = page.getByLabel('English WebVTT captions')
  await editor.fill(track)
  const save = page.getByRole('button', { name: 'Save captions' })
  await save.click()
  await expect(page.getByText('Retry saving.')).toBeVisible()
  await expect(editor).toHaveValue(track)
  await save.click()
  await expect(page.getByText('Captions saved.')).toBeVisible()
  await expect(save).toBeDisabled()
})
