import { expect, test } from '@playwright/test'
import { gotoHydrated, mockMemberSession, mockSignedOutSession } from './support/session'

test('the museum remains walkable without WebGL or a working backdrop', async ({ page }) => {
  await mockSignedOutSession(page)
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...options: unknown[]) {
      if (type.startsWith('webgl')) return null
      return Reflect.apply(getContext, this, [type, ...options])
    } as typeof getContext
  })
  await page.route('**/t/p/w1280/**', route => route.abort())
  await gotoHydrated(page, '/discover')
  await page.getByRole('button', { name: 'Museum', exact: true }).click()
  const museum = page.getByRole('region', { name: /film museum/i })
  const hall = museum.locator('[data-renderer="css"]')
  await expect(hall).toBeVisible()
  const artwork = hall.locator('[data-exhibit]').first()
  await expect(artwork).toBeAttached()
  const projection = hall.locator('[data-exhibit="10"]')
  await expect(projection).toBeVisible()
  await expect(projection.locator('img[src*="w1280"]')).toHaveCount(0)

  // A walk changes the projection of a stationary exhibit, independently of visitors.
  const position = () => artwork.evaluate(image => Math.round(image.getBoundingClientRect().width))
  const initial = await position()
  await page.keyboard.press('ArrowUp')
  await expect.poll(position).not.toBe(initial)
  const picker = page.getByLabel('Choose gallery')
  const initialRoom = await picker.inputValue()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
  await expect(picker).not.toHaveValue(initialRoom)
  const afterWalk = await position()
  const turn = museum.getByRole('button', { name: 'Turn right' })
  if (test.info().project.name.includes('mobile')) await turn.tap()
  else await turn.click()
  await expect.poll(position).not.toBe(afterWalk)
  const forward = museum.getByRole('button', { name: 'Walk forward' })
  await expect(forward).toBeInViewport()
  const afterTurn = await position()
  if (test.info().project.name.includes('mobile')) await forward.tap()
  else await forward.click()
  await expect.poll(position).not.toBe(afterTurn)
})

test('new picks replace both the exhibit and the projection during a visit', async ({ page }) => {
  await mockMemberSession(page)
  await page.addInitScript(() => {
    localStorage.setItem('discover-view', 'Museum')
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...options: unknown[]) {
      if (type.startsWith('webgl')) return null
      return Reflect.apply(original, this, [type, ...options])
    } as typeof original
  })
  let film = { id: 100, title: 'First movie', posterPath: '/first.jpg', year: 2001 }
  await page.route('**/api/lumi', route => route.fulfill({ json: { films: [film] } }))
  await page.route('**/t/p/**', route => route.fulfill({
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="6"/>',
  }))
  await gotoHydrated(page, '/discover')
  const picker = page.getByLabel('Choose gallery')
  await picker.selectOption({ label: 'Picked for you by Lumi' })
  const hall = page.locator('[data-renderer="css"]')
  const frame = hall.locator('[data-exhibit="0"] img')
  const screen = hall.locator('[data-exhibit="10"] img')
  await expect(screen).toHaveAttribute('src', /first.jpg/)
  const original = await hall.elementHandle()
  film = { ...film, id: 101, title: 'Second movie', posterPath: '/second.jpg' }
  await page.evaluate(() => window.dispatchEvent(new Event('lumi-taste-change')))
  await expect(screen).toHaveAttribute('src', /second.jpg/)
  await expect(frame).toHaveAttribute('alt', film.title)
  await expect(page.getByRole('link', { name: 'View movie' })).toHaveAttribute('href', '/movie/101')
  expect(await original?.evaluate(node => node.isConnected)).toBe(true)
  await page.getByRole('button', { name: 'Browse', exact: true }).click()
  await expect(page.getByLabel('Lumi picks').getByText(film.title)).toBeVisible()
})
