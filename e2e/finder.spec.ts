import { expect, test } from '@playwright/test'

test('identify a film with no spoilers, refine it and carry it into Blend', async ({ page }) => {
  await page.goto('/find')
  const description = page.getByLabel('What do you remember?')
  const query = 'A girl works in a bathhouse for spirits and her parents become pigs'
  await description.fill(query)
  const response = page.waitForResponse(res => res.url().endsWith('/api/finder'))
  await page.getByRole('button', { name: 'Find my movie' }).click()
  const data = await (await response).json()
  expect(data.semantic).toBe(true)
  expect(JSON.stringify(data)).not.toContain('overview')
  expect(page.url()).not.toContain('bathhouse')
  const top = page.getByRole('article').first()
  await expect(top.getByRole('link', { name: 'Spirited Away', exact: true })).toBeVisible()
  await top.getByRole('button', { name: 'Wrong film' }).click()
  await expect(page.getByText(/Undo skip .*Spirited Away/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Spirited Away', exact: true })).toHaveCount(0)
  await page.getByText(/Undo skip .*Spirited Away/).click()
  await expect(top.getByRole('link', { name: 'Spirited Away', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await top.getByRole('link', { name: 'Blend this film' }).click()
  await expect(page.getByText('Spirited Away', { exact: false }).first()).toBeVisible()
})

test('enforce request limits', async ({ request }) => {
  for (const data of [{text:'ok'}, {text:'x'.repeat(651)}, {text:'search', year:1600}, {text:'test', exclude:['1']}]) {
    const result = await request.post('/api/finder', { data })
    expect(result.status()).toBe(400)
  }
})
