import Link from 'next/link'
import { publicPageMetadata } from '@/lib/seo'
import { editions } from '@/lib/blog-editions'
import { formatKeys, formats, type BlogCard } from '@/lib/blog'
import { publishedPosts } from '@/services/blog'
import { StoryCard } from '@/components/blog/Reading'
import Button from '@/components/ui/Button'

export const metadata = publicPageMetadata({
  title: 'Film blog', path: '/blog',
  description: 'Read movie reviews, watchlists and production diaries. Share your own story and hide the spoilers.',
})

type Params = { format?: string; q?: string; page?: string }
export default async function Blog({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams
  const format = formatKeys.find(k => k === params.format)
  const query = typeof params.q === 'string' ? params.q.trim().slice(0, 60).replaceAll('\0', '') : ''
  const page = Math.max(1, Math.min(10000, Number.parseInt(params.page ?? '', 10) || 1))
  function href(category = '', offset = 1, search = query) {
    const p = new URLSearchParams()
    if (category) p.set('format', category)
    if (search) p.set('q', search)
    if (offset > 1) p.set('page', String(offset))
    return p.size ? '/blog?' + p : '/blog'
  }

  let members: BlogCard[] = []
  let more = false
  let offline = false
  try {
    const result = await publishedPosts(format, page, query)
    members = result.cards
    more = result.more
  } catch (error) {
    console.error('[blog]', error instanceof Error ? error.name : 'Unavailable')
    offline = true
  }
  const staff = page === 1 ? editions.filter(p => (!format || p.format === format) &&
    (p.title + ' ' + p.intro + ' NoSpoilers editors').toLowerCase().includes(query.toLowerCase())) : []
  const [lead, ...posts] = [...members, ...staff]
  return (
    <div className="mx-auto max-w-7xl px-5 pb-20 pt-10 sm:px-8 md:pt-14">
      <header className="flex flex-wrap items-center justify-between gap-5">
        <h1 className="font-display text-5xl text-ns-text sm:text-6xl">Film blog</h1>
        <div className="flex items-center gap-4">
          <Link className="py-3 font-semibold text-ns-muted hover:text-ns-text" href="/blog/studio">My posts</Link>
          <Button href="/blog/write">Write a post <span aria-hidden="true">↗</span></Button>
        </div>
      </header>
      <div className="mb-8 mt-6 flex flex-col justify-between gap-4 border-y border-ns-border py-3 lg:flex-row lg:items-center">
        <nav aria-label="Post categories" className="flex flex-wrap gap-x-5 gap-y-1">
          {(['', ...formatKeys] as const).map(key => (
            <Link key={key} href={href(key)} aria-current={(format ?? '') === key ? 'page' : undefined}
              className="flex min-h-11 items-center border-b-2 border-transparent text-sm font-semibold text-ns-muted hover:text-ns-text aria-[current=page]:border-ns-secondary aria-[current=page]:text-ns-text">
              {key ? formats[key].name : 'All posts'}
            </Link>
          ))}
        </nav>
        <form action="/blog" role="search" className="flex items-center rounded-full border border-ns-border-strong px-4 focus-within:border-ns-secondary">
          {format && <input type="hidden" name="format" value={format} />}
          <input key={query} type="search" name="q" aria-label="Search posts" placeholder="Search the blog" defaultValue={query} maxLength={60}
            className="min-h-11 w-full min-w-0 bg-transparent text-base text-ns-text outline-none placeholder:text-ns-subtle" />
          <button aria-label="Search blog" className="ml-2 min-h-11 px-1 text-lg text-ns-secondary-readable">→</button>
        </form>
      </div>
      {offline && <p role="status" className="mb-6 text-ns-muted">Member posts are temporarily unavailable. <Link className="underline" href={href(format, page)}>Try again</Link></p>}
      {query && <p className="mb-6 break-words text-ns-muted">Results for “{query}” · <Link className="underline" href={href(format, 1, '')}>Clear search</Link></p>}
      {lead ? (
        <>
          <StoryCard post={lead} lead />
          {!!posts.length && (
            <div className="mt-12 grid gap-x-6 gap-y-10 border-t border-ns-border pt-9 sm:grid-cols-2 lg:grid-cols-3">
              {posts.map(post => <StoryCard post={post} key={post.id} />)}
            </div>
          )}
        </>
      ) : (
        <section className="py-12 text-center">
          <h2 className="mb-5 font-display text-3xl text-ns-text">No posts found</h2>
          <Button href="/blog" variant="outline">Show all posts</Button>
        </section>
      )}
      <nav aria-label="Blog pages" className="mt-10 flex justify-between text-ns-secondary-readable">
        {page > 1 && <Link href={href(format, page - 1)}>← Previous</Link>}
        {more && <Link className="ml-auto" href={href(format, page + 1)}>Next page →</Link>}
      </nav>
    </div>
  )
}
