import Link from 'next/link'
import Image from 'next/image'
import { tmdbImageUrl, formatYear } from '@/lib/utils'
import PosterImage from './PosterImage'
import PosterRail from './PosterRail'
import type { TMDbMovie } from '@/types'

interface DiscoverSectionProps {
  title: string
  description?: string
  movies: Pick<TMDbMovie, 'id' | 'title' | 'poster_path' | 'backdrop_path' | 'release_date'>[]
  /** A crawlable link to the full list behind this shelf. */
  link?: { href: string; label: string }
}

/**
 * Cards render on the server and pass into the client rail as children, so
 * movie overviews never reach the browser from this page.
 */
export default function DiscoverSection({ title, description, movies, link }: DiscoverSectionProps) {
  if (movies.length === 0) return null

  const headingId = `rail-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

  return (
    <section aria-labelledby={headingId} className="ns-reveal scroll-mt-24">
      <PosterRail
        label={`${title} films`}
        controlsLabel={title}
        heading={(
          <>
            <h2 id={headingId} className="font-display text-3xl text-ns-text sm:text-4xl">{title}</h2>
            {description && <p className="mt-1.5 text-base text-ns-muted">{description}</p>}
            {link && (
              <Link
                href={link.href}
                className="mt-1 inline-flex min-h-10 items-center text-sm font-semibold text-ns-text underline decoration-ns-border-strong underline-offset-4 transition-colors hover:decoration-ns-text"
              >
                {link.label} <span aria-hidden="true" className="ml-1">→</span>
              </Link>
            )}
          </>
        )}
      >
        {movies.map((movie, index) => {
          const panoramic = movie.backdrop_path && (title === 'Popular now' || (index === 0 && link))
          return (
            <Link key={movie.id} href={`/movie/${movie.id}`} aria-label={`View ${movie.title}`}
              className={`group relative shrink-0 snap-start overflow-hidden rounded-md bg-ns-surface motion-safe:transition-transform motion-safe:duration-500 motion-safe:hover:-translate-y-1 ${
                panoramic ? 'aspect-[16/10] h-[clamp(12rem,21vw,23rem)]' : 'aspect-[2/3] h-[clamp(12rem,21vw,23rem)]'
              }`}>
              {panoramic
                ? <Image src={tmdbImageUrl(movie.backdrop_path, 'w780')} alt="" fill sizes="(max-width: 900px) 308px, 34vw" className="object-cover motion-safe:transition-transform motion-safe:duration-500 group-hover:scale-105" />
                : <PosterImage path={movie.poster_path} sizes="(max-width: 900px) 128px, 14vw" className="motion-safe:transition-transform motion-safe:duration-500 group-hover:scale-105" />}
              <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/70 to-transparent px-4 pb-4 pt-14 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 ${panoramic || !movie.poster_path ? '' : 'opacity-0'}`}>
                <p className="font-display text-xl font-semibold">{movie.title}</p>
                <p className="mt-1 text-sm text-white/75">{formatYear(movie.release_date)}</p>
              </div>
            </Link>
          )
        })}
      </PosterRail>
    </section>
  )
}
