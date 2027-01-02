import type { MetadataRoute } from 'next'
import { prisma } from '@/lib/db'
import { editions } from '@/lib/blog-editions'
import { absoluteUrl } from '@/lib/seo'
import { guidePath, MOVIE_GUIDES, TONIGHT_PICKS } from '@/lib/movie-guides'
import { getGuideMovies } from '@/services/movie-guides'
import { getTrendingMovies, getPopularMovies, getTopRatedMovies, getNowPlaying } from '@/services/tmdb'
import type { TMDbMovie } from '@/types'

export const revalidate = 3600

// Only select public identifiers. Draft edits do not change a post's public URL.
async function communityPages(): Promise<MetadataRoute.Sitemap> {
  if (!process.env.DATABASE_URL) return []
  const [posts, collections] = await Promise.allSettled([
    prisma.blogPost.findMany({
      where: { publishedAt: { not: null } },
      select: { id: true },
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      take: 10000,
    }),
    prisma.collection.findMany({
      where: { isPublic: true, movies: { some: {} } },
      select: { id: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: 10000,
    }),
  ])
  const pages: MetadataRoute.Sitemap = []
  if (posts.status === 'fulfilled') {
    for (const post of posts.value) pages.push({ url: absoluteUrl('/blog/' + post.id) })
  }
  if (collections.status === 'fulfilled') {
    for (const list of collections.value) pages.push({ url: absoluteUrl('/collections/' + list.id) })
  }
  return pages
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = [
    '/collections', '/collections/trending',
    '/blog', ...editions.map(post => '/blog/' + post.id),
    '/', '/discover', '/movie-recommendations', '/blend', '/find', '/pro', '/theater', '/privacy', '/privacy/extension',
    ...MOVIE_GUIDES.map(guidePath),
  ].map(path => ({ url: absoluteUrl(path) }))

  // These public catalogs also feed the homepage and Discover. A failed feed
  // must not prevent discovery of the static pages or the other movie feeds.
  const community = communityPages()
  const catalogs = await Promise.allSettled<TMDbMovie[]>([
    ...[getTrendingMovies('week'), getPopularMovies(), getTopRatedMovies(), getNowPlaying()]
      .map(feed => feed.then(response => response.results)),
    // Same cached requests as the guide pages, so this adds no TMDb traffic.
    ...MOVIE_GUIDES.map(guide => getGuideMovies(guide)),
  ])
  const ids = new Set(TONIGHT_PICKS.map(movie => movie.id))
  for (const catalog of catalogs) {
    if (catalog.status !== 'fulfilled') continue
    for (const movie of catalog.value) {
      if (!movie.adult && Number.isSafeInteger(movie.id) && movie.id > 0) ids.add(movie.id)
    }
  }

  // TMDb does not provide content modification dates here. Do not invent them.
  const movies = [...ids].sort((a, b) => a - b).map(id => ({ url: absoluteUrl(`/movie/${id}`) }))
  const publicContent = await community
  return [...pages, ...publicContent, ...movies]
}
