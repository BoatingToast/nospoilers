import { expect, test } from '@playwright/test'

const origin = 'https://www.nospoilers.xyz'
// HTML-limited crawlers receive complete metadata before streaming begins.
const crawler = { 'User-Agent': 'Twitterbot/1.0' }

test('homepage exposes canonical metadata, brand data, and public content without JavaScript', async ({ request }) => {
  const response = await request.get('/', { headers: crawler })
  expect(response.status()).toBe(200)
  const html = await response.text()
  expect(html).toContain('<title>NoSpoilers — Spoiler-Free Movie Recommendations</title>')
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1]
  expect(canonical && new URL(canonical).href).toBe(`${origin}/`)
  expect(html.match(/rel="canonical"/g)).toHaveLength(1)
  expect(html).toContain('name="twitter:card" content="summary_large_image"')
  // The hero animates word by word, so compare the text without its markup.
  const visibleText = html.replace(/<[^>]+>/g, '')
  expect(visibleText).toContain('Discover movies. Without spoilers.')
  expect(visibleText).toContain('Spoiler-free movie recommendations.')
  expect(html).toContain('href="/movie-recommendations"')
  const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]))
  expect(data[0]['@graph']).toEqual(expect.arrayContaining([
    expect.objectContaining({ '@type': 'WebSite', name: 'NoSpoilers', url: `${origin}/` }),
    expect.objectContaining({ '@type': 'Organization', name: 'NoSpoilers' }),
  ]))
})

test('robots and sitemap expose canonical public URLs and deduplicate movie feeds', async ({ request }) => {
  const robots = await request.get('/robots.txt')
  expect(robots.status()).toBe(200)
  const rules = await robots.text()
  expect(rules).toContain('Allow: /')
  expect(rules).toContain(`Sitemap: ${origin}/sitemap.xml`)
  // Account URLs must remain crawlable for their noindex headers to be read.
  expect(rules).not.toContain('Disallow: /login')

  const sitemap = await request.get('/sitemap.xml')
  expect(sitemap.status()).toBe(200)
  const xml = await sitemap.text()
  const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1])
  expect(urls).toEqual(expect.arrayContaining([
    `${origin}/collections`, `${origin}/collections/trending`,
    `${origin}/movie/8392`, `${origin}/movie/76`, `${origin}/movie/329865`,
    `${origin}/blend`, `${origin}/find`, `${origin}/movie-recommendations/date-night-movies`,
  ]))
  expect(urls.length).toBeGreaterThan(6)
  expect(new Set(urls).size).toBe(urls.length)
  expect(urls).toContain(`${origin}/movie/603`)
  expect(urls).toContain(`${origin}/movie-recommendations`)
  expect(urls).toContain(`${origin}/movie-recommendations/best-sci-fi-movies`)
  expect(urls).toContain(`${origin}/movie-recommendations/movies-to-watch-blind`)
  expect(urls.every(url => url.startsWith(`${origin}/`))).toBe(true)
  expect(urls.some(url => /\/(login|search|dashboard|settings|watchlist|movie-night)(\/|\?|$)/.test(url))).toBe(false)
  expect(xml).not.toContain('<lastmod>')
})

test('movie metadata and structured data describe the film without leaking its synopsis', async ({ request }) => {
  const response = await request.get('/movie/603', { headers: crawler })
  expect(response.status()).toBe(200)
  const html = await response.text()
  expect(html).toContain('<title>The Matrix (1999) — Spoiler-Free Movie Guide | NoSpoilers</title>')
  expect(html).toContain(`<link rel="canonical" href="${origin}/movie/603"`)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]
  expect(description).toContain('The Matrix (1999)')
  expect(description).not.toContain('computer hacker')
  const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]))
  const movie = data[0]['@graph'].find((item: Record<string, unknown>) => item['@type'] === 'Movie')
  expect(movie).toMatchObject({ name: 'The Matrix', duration: 'PT136M', datePublished: '1999-03-31' })
  expect(movie.description).not.toContain('computer hacker')
  expect(movie).not.toHaveProperty('aggregateRating')
  expect(data[0]['@graph'].some((item: Record<string, unknown>) => item['@type'] === 'BreadcrumbList')).toBe(true)
})

test('movie pages link their genres to recommendation guides and target "movies like" searches', async ({ request }) => {
  const html = await (await request.get('/movie/603', { headers: crawler })).text()
  expect(html).toContain('href="/movie-recommendations/best-sci-fi-movies"')
  expect(html).toContain('href="/movie-recommendations/best-action-movies"')
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]
  expect(description).toContain('movies like The Matrix')
})

test('a recommendation guide is a crawlable, spoiler-free ranked list with carousel markup', async ({ request }) => {
  const path = '/movie-recommendations/best-sci-fi-movies'
  const response = await request.get(path, { headers: crawler })
  expect(response.status()).toBe(200)
  expect(response.headers()['x-robots-tag']).toBeUndefined()
  const html = await response.text()
  expect(html).toContain('<title>Best Sci-Fi Movies of All Time, Without Spoilers | NoSpoilers</title>')
  expect(html).toContain(`<link rel="canonical" href="${origin}${path}"`)
  expect(html.match(/<h1[\s>]/g)).toHaveLength(1)
  const visibleText = html.replace(/<[^>]+>/g, '')
  expect(visibleText).toContain('The best science fiction movies')
  expect(html).toContain('href="/movie/603"')
  // The list must never fall back to TMDb overviews.
  expect(html).not.toContain('computer hacker')

  const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]))
  const graph = data[0]['@graph']
  const list = graph.find((item: Record<string, unknown>) => item['@type'] === 'ItemList')
  expect(list.itemListElement[0]).toEqual({ '@type': 'ListItem', position: 1, url: `${origin}/movie/603` })
  expect(list.numberOfItems).toBe(list.itemListElement.length)
  expect(graph.some((item: Record<string, unknown>) => item['@type'] === 'BreadcrumbList')).toBe(true)
})

test('the recommendations hub links to every guide', async ({ request }) => {
  const html = await (await request.get('/movie-recommendations', { headers: crawler })).text()
  for (const slug of ['best-movies-of-all-time', 'movies-to-watch-blind', 'best-horror-movies', 'new-movies']) {
    expect(html).toContain(`href="/movie-recommendations/${slug}"`)
  }
})

test('unknown guide slugs are not-found pages, not empty lists', async ({ request }) => {
  const response = await request.get('/movie-recommendations/best-imaginary-movies', { headers: crawler })
  expect([200, 404]).toContain(response.status())
  const html = await response.text()
  expect(html).toContain('<meta name="robots" content="noindex"')
  expect(html).not.toContain('"@type":"ItemList"')
})

test('movie tools and recommendation guides are discoverable in server HTML', async ({ request }) => {
  const response = await request.get('/movie-recommendations', { headers: crawler })
  const html = await response.text()
  const markup = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
  const graph = JSON.parse(markup![1])['@graph']
  const collection = graph.find((node: Record<string, unknown>) => node['@type'] === 'CollectionPage')
  const tonight = graph.find((node: Record<string, unknown>) => node.name === 'What should I watch tonight?')
  expect(tonight.itemListElement).toHaveLength(3)
  const links = collection.mainEntity.itemListElement
  expect(links.length).toBeGreaterThan(0)
  expect(links).toContainEqual(expect.objectContaining({ url: `${origin}/movie-recommendations/date-night-movies` }))
  for (const { url } of [...links, ...tonight.itemListElement]) expect(html).toContain(`href="${new URL(url).pathname}"`)

  for (const path of ['/blend', '/find']) {
    expect(html).toContain(`href="${path}"`)
    const page = await request.get(path, { headers: crawler })
    expect(page.status()).toBe(200)
    expect(page.headers()['x-robots-tag']).toBeUndefined()
    const body = await page.text()
    expect(body).toContain(`rel="canonical" href="${origin}${path}"`)
    expect(body).toContain('name="robots" content="index, follow')
    expect(body).not.toContain('name="robots" content="noindex')
  }
  const shared = await request.get('/blend?a=603&b=27205', { headers: crawler })
  expect(await shared.text()).toContain(`rel="canonical" href="${origin}/blend"`)
})

test('visitors can reach the date night guide without JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false, viewport: { width: 390, height: 844 } })
  try {
    await page.goto('/movie-recommendations')
    await page.getByRole('link', { name: 'Date night movies', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Date night movies under two hours')
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${origin}/movie-recommendations/date-night-movies`)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index, follow/)
    await expect(page.getByRole('link', { name: 'Find movies like two favorites' })).toHaveAttribute('href', '/blend')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    await page.close()
  }
})

test('invalid movie IDs render a noindex not-found page instead of a duplicate movie', async ({ request }) => {
  for (const path of ['/movie/603junk', '/movie/0', '/movie/999999999']) {
    const response = await request.get(path, { headers: crawler })
    // Next's parent loading boundaries may already have sent a 200 status.
    // A streamed notFound() must still produce the not-found UI and noindex.
    expect([200, 404], path).toContain(response.status())
    const html = await response.text()
    expect(html).toContain('<meta name="robots" content="noindex"')
    expect(html).toContain('This page could not be found')
    expect(html).not.toContain('"@type":"Movie"')
  }
})

test('public pages have their own canonicals while account and search pages are noindex', async ({ request }) => {
  for (const path of ['/discover', '/movie-recommendations', '/movie-recommendations/new-movies', '/theater', '/privacy', '/privacy/extension']) {
    const response = await request.get(path, { headers: crawler })
    expect(response.status(), path).toBe(200)
    expect(await response.text()).toContain(`<link rel="canonical" href="${origin}${path}"`)
    expect(response.headers()['x-robots-tag']).toBeUndefined()
  }
  for (const path of ['/login', '/register', '/search?q=Matrix', '/settings/privacy', '/movie-night', '/theater/preview']) {
    const response = await request.get(path, { headers: crawler, maxRedirects: 0 })
    expect(response.headers()['x-robots-tag'], path).toContain('noindex')
  }
})

test('published film writing has category canonicals and search results stay out of the index', async ({ request }) => {
  const category = await request.get('/blog?format=review', { headers: crawler })
  expect(await category.text()).toContain(`rel="canonical" href="${origin}/blog?format=review"`)
  const page = await request.get('/blog?format=list&page=2', { headers: crawler })
  expect(await page.text()).toContain(`rel="canonical" href="${origin}/blog?format=list&amp;page=2"`)
  const results = await request.get('/blog?q=watch', { headers: crawler })
  expect(await results.text()).toContain('name="robots" content="noindex')

  const article = await request.get('/blog/before-sunrise-at-walking-speed', { headers: crawler })
  const html = await article.text()
  const markup = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
  expect(JSON.parse(markup![1])).toMatchObject({
    '@type': 'BlogPosting',
    url: `${origin}/blog/before-sunrise-at-walking-speed`,
    mentions: [expect.objectContaining({ '@type': 'Movie', url: `${origin}/movie/76` })],
  })
  expect(html).toContain('href="/movie/76"')
})

test('the shared social preview is a cacheable PNG', async ({ request }) => {
  const response = await request.get('/og')
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('image/png')
  expect((await response.body()).subarray(1, 4).toString()).toBe('PNG')
})
