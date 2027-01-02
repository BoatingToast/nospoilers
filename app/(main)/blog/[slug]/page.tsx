import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { publishedPost } from '@/services/blog'
import { editions } from '@/lib/blog-editions'
import { absoluteUrl, publicPageMetadata, SITE_NAME } from '@/lib/seo'
import { ArticlePage, byline } from '@/components/blog/Reading'
import { covers, formats } from '@/lib/blog'
import JsonLd from '@/components/seo/JsonLd'

export const dynamic = 'force-dynamic'
type Props = { params: Promise<{ slug: string }> }
const getPost = cache(async (slug: string) => editions.find(p => p.id === slug) ?? publishedPost(slug))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await getPost((await params).slug)
  if (!post) notFound()
  const path = '/blog/' + post.id
  const metadata = publicPageMetadata({
    title: post.title, path, description: post.intro,
    image: { url: absoluteUrl(`/journal/${post.cover}.webp`), alt: covers[post.cover] },
  })
  return { ...metadata, openGraph: { ...metadata.openGraph, type: 'article', publishedTime: post.published, authors: [byline(post.username)] } }
}

export default async function Article({ params }: Props) {
  const post = await getPost((await params).slug)
  if (!post) notFound()
  const url = absoluteUrl('/blog/' + post.id)
  const films = post.sections.flatMap(section => section.film && !section.spoiler ? [{
    '@type': 'Movie',
    name: section.film.title,
    url: absoluteUrl(`/movie/${section.film.id}`),
  }] : [])
  return (
    <div data-public-page="">
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        mainEntityOfPage: url,
        url,
        headline: post.title,
        description: post.intro,
        datePublished: post.published,
        articleSection: formats[post.format].name,
        image: absoluteUrl(`/journal/${post.cover}.webp`),
        author: {
          '@type': post.username ? 'Person' : 'Organization',
          name: post.username ? byline(post.username) : SITE_NAME,
        },
        publisher: { '@id': absoluteUrl('/#organization') },
        mentions: films.length ? films : undefined,
      }} />
      <ArticlePage post={post} />
    </div>
  )
}
