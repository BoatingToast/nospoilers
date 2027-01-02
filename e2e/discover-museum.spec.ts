import { expect, test } from '@playwright/test'
import { mockSignedOutSession } from './support/session'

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
  await page.goto('/discover', { waitUntil: 'domcontentloaded' })
  const museum = page.getByRole('region', { name: /film museum/i })
  const hall = museum.locator('[data-renderer="css"]')
  await expect(hall).toBeVisible()
  const artwork = hall.locator('[data-exhibit]').first()
  await expect(artwork).toBeAttached()
  await expect(hall.locator('canvas').first()).toBeVisible()

  // A walk changes the projection of a stationary exhibit, independently of visitors.
  const position = () => artwork.evaluate(image => Math.round(image.getBoundingClientRect().width))
  const initial = await position()
  await page.keyboard.press('ArrowUp')
  await expect.poll(position).not.toBe(initial)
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
