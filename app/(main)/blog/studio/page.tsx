import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { authOptions } from '@/lib/auth'
import { myPosts } from '@/services/blog'
import { formats } from '@/lib/blog'
import { CoverImage, postDate } from '@/components/blog/Reading'
import Button from '@/components/ui/Button'
import PageHeader from '@/components/ui/PageHeader'

export const metadata = { title: 'My blog posts', robots: { index: false, follow: false } }

export default async function Studio({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = (await getServerSession(authOptions))?.user
  if (!user?.id) redirect('/login?callbackUrl=/blog/studio')
  const page = Math.max(1, Math.min(10000, parseInt((await searchParams).page ?? '', 10) || 1))
  const { posts, more } = await myPosts(user.id, page)
  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <Link href="/blog" className="mb-8 block text-ns-muted hover:text-ns-text">← Film blog</Link>
      <PageHeader title="My posts" actions={<Button href="/blog/write">Write a post</Button>} />
      {!posts.length && <p className="mt-8 text-lg text-ns-muted">Your saved drafts and published stories will appear here.</p>}
      <ul className="mt-8 divide-y divide-ns-border">
        {posts.map(p => (
          <li key={p.id} className="flex flex-wrap items-center gap-4 py-6">
            <Link href={`/blog/write?id=${p.id}`} className="flex min-w-0 flex-1 flex-wrap items-center gap-4 hover:underline">
              <div className="w-28"><CoverImage cover={p.cover} /></div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ns-secondary-readable">{p.status}</p>
                <h2 className="mt-1 break-words font-heading text-xl font-bold text-ns-text">{p.title.trim() || 'Untitled post'}</h2>
                <p className="mt-1 text-sm text-ns-muted">{formats[p.format].name} · Edited {postDate(p.updated)}</p>
              </div>
            </Link>
            <div className="flex flex-wrap gap-4 text-sm font-semibold text-ns-text">
              {p.live && <Link className="py-3 hover:underline" href={`/blog/${p.id}`}>View live</Link>}
              <Link className="py-3 hover:underline" href={`/blog/write?id=${p.id}`}>Edit</Link>
            </div>
          </li>
        ))}
      </ul>
      <nav className="mt-6 flex justify-between text-ns-secondary-readable" aria-label="My post pages">
        {page > 1 && <Link href={`/blog/studio?page=${page - 1}`}>← Previous</Link>}
        {more && <Link href={`/blog/studio?page=${page + 1}`}>Next page →</Link>}
      </nav>
    </div>
  )
}
