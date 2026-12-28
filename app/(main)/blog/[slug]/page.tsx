import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { publishedPost } from '@/services/blog'
import { editions } from '@/lib/blog-editions'
import { absoluteUrl, publicPageMetadata } from '@/lib/seo'
import { ArticlePage, byline } from '@/components/blog/Reading'
import { covers } from '@/lib/blog'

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
  return <ArticlePage post={post} />
}
