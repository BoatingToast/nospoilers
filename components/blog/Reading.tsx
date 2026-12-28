import Image from 'next/image'
import Link from 'next/link'
import { card, covers, formats, type Article, type BlogCard, type Story } from '@/lib/blog'

export function byline(username: string | null) {
  return username ? '@' + username : 'NoSpoilers editors'
}
export function postDate(stamp: string) {
  return new Date(stamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

export function CoverImage({ cover, lead = false }: Pick<Story, 'cover'> & { lead?: boolean }) {
  return <div className={`relative overflow-hidden rounded-2xl bg-ns-surface ${lead ? 'aspect-video sm:aspect-[16/9] lg:aspect-auto lg:min-h-80' : 'aspect-video'}`}>
    <Image src={`/journal/${cover}.webp`} alt={covers[cover]} fill unoptimized loading="eager"
      className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]" />
  </div>
}

export function StoryCard({ post, lead = false }: { post: BlogCard; lead?: boolean }) {
  return (
    <Link href={`/blog/${post.id}`} className={lead ? 'group grid gap-5 lg:grid-cols-[1.55fr_1fr] lg:gap-10' : 'group block'}>
      <CoverImage cover={post.cover} lead={lead} />
      <div className={lead ? 'flex flex-col justify-center lg:py-5' : 'mt-4'}>
        <div className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-ns-secondary-readable">
          {formats[post.format].name} <span className="text-ns-subtle">·</span> <span className="text-ns-muted">{post.minutes} min read</span>
          {post.spoilers && <span className="text-ns-muted">· Hidden spoilers</span>}
        </div>
        <h2 className={`mt-2 break-words text-ns-text group-hover:underline group-hover:decoration-ns-secondary group-hover:underline-offset-4 ${lead ? 'font-display text-4xl leading-tight sm:text-5xl' : 'font-heading text-2xl font-bold leading-tight'}`}>{post.title}</h2>
        <p className={`mt-3 break-words leading-relaxed text-ns-muted ${lead ? 'text-lg' : 'line-clamp-3'}`}>{post.intro}</p>
        <p className="mt-5 break-words text-sm text-ns-muted">{byline(post.username)} · {postDate(post.published)}</p>
      </div>
    </Link>
  )
}

export function Reading({ story, username, published }: { story: Story; username: string | null; published?: string }) {
  const { minutes, spoilers } = card(story)
  return (
    <article className="mx-auto max-w-4xl text-ns-text">
      <header className="mx-auto max-w-2xl">
        <p className="font-semibold text-ns-secondary-readable">{formats[story.format].name} · {minutes} min read</p>
        <h1 className="mt-3 break-words font-display text-4xl leading-tight sm:text-6xl">{story.title.trim() || 'Untitled post'}</h1>
        <p className="mt-5 whitespace-pre-wrap break-words text-xl leading-relaxed text-ns-muted">{story.intro}</p>
        <p className="my-6 flex flex-wrap items-center gap-2 break-all text-sm text-ns-muted">
          {username ? <Link className="font-semibold text-ns-text hover:underline" href={`/profile/${username}`}>{byline(username)}</Link> : byline(username)}
          {published && <> · <time dateTime={published}>{postDate(published)}</time></>}
        </p>
      </header>
      <CoverImage cover={story.cover} />
      <div className="mx-auto mt-10 max-w-2xl space-y-10">
        {spoilers && <p className="border-l-4 border-ns-secondary pl-4 text-ns-muted">This post includes spoilers. Open each hidden section when you’re ready.</p>}
        {story.sections.map((s, index) => {
          const content = <div className="space-y-5 break-words">
            {(s.heading || story.format === 'list') && (
              <h2 className="font-heading text-2xl font-bold sm:text-3xl">
                {story.format === 'list' && <span className="mr-3 text-ns-secondary-readable">{index + 1}.</span>}
                {s.heading || s.film?.title || 'Pick ' + (index + 1)}
              </h2>
            )}
            {s.body.split(/\n\s*\n/).map((paragraph, i) => (
              <p key={i} className="whitespace-pre-line text-lg leading-[1.85]">{paragraph}</p>
            ))}
            {s.film && <Link className="inline-block py-2 font-semibold text-ns-secondary-readable hover:underline" href={`/movie/${s.film.id}`}>Explore {s.film.title} →</Link>}
          </div>
          return s.spoiler ? (
            <details key={index} className="rounded-2xl bg-ns-surface p-5 open:space-y-5">
              <summary className="cursor-pointer font-semibold text-ns-secondary-readable">Reveal spoilers in section {index + 1}</summary>
              {content}
            </details>
          ) : <section key={index}>{content}</section>
        })}
      </div>
    </article>
  )
}

export function ArticlePage({ post }: { post: Article }) {
  return <div className="mx-auto max-w-5xl px-5 py-9 sm:py-14">
    <Link href="/blog" className="mb-9 inline-flex text-ns-muted hover:text-ns-text">← Film blog</Link>
    <Reading story={post} username={post.username} published={post.published} />
    <footer className="mx-auto mt-14 flex max-w-2xl flex-wrap justify-between gap-5 border-t border-ns-border py-6 text-ns-secondary-readable">
      <Link href="/blog">Read more stories →</Link>
      <Link href="/blog/write">Write a post →</Link>
    </footer>
  </div>
}
