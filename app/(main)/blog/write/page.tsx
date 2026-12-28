import { getServerSession } from 'next-auth'
import { notFound, redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { myPost } from '@/services/blog'
import Writer from '@/components/blog/Writer'

export const metadata = { title: 'Write a post', robots: { index: false, follow: false } }

export default async function Write({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams
  if (id !== undefined && typeof id !== 'string') notFound()
  const user = (await getServerSession(authOptions))?.user
  if (!user?.id) {
    const path = '/blog/write' + (id ? '?id=' + encodeURIComponent(id) : '')
    redirect('/login?callbackUrl=' + encodeURIComponent(path))
  }
  const post = id ? await myPost(user.id, id) : null
  if (id && !post) notFound()
  return <Writer key={id ?? 'new'} username={user.name || 'Writer'} initial={post && { id: id!, ...post }} />
}
