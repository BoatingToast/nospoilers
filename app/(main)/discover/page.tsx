import Link from 'next/link'
import { publicPageMetadata } from '@/lib/seo'
import {
  getTrendingMovies,
  getPopularMovies,
  getTopRatedMovies,
  getNowPlaying,
  getHiddenGems,
  getMoviesByGenre,
} from '@/services/tmdb'
import DiscoverSection from '@/components/discover/DiscoverSection'
import DiscoverModes from '@/components/discover/DiscoverModes'
import { permanentCollection, type GalleryFilm } from '@/components/discover/collection'
import Button from '@/components/ui/Button'
import EmptyState from '@/components/ui/EmptyState'
import { GENRE_NAMES } from '@/services/dna'
import SearchModal from '@/components/ui/SearchModal'
import { curateDistinctMovieShelf } from '@/lib/movie-quality'
import { getMovieGuide, guidePath } from '@/lib/movie-guides'
import { formatRating, formatYear } from '@/lib/utils'
import type { TMDbMovie } from '@/types'

export const metadata = publicPageMetadata({
  title: 'Discover Movies — Trending, Top Rated & Hidden Gems',
  description: 'Browse trending movies, new releases, top-rated films, and hidden gems. Discover drama, thriller, sci-fi, and comedy with spoiler controls on NoSpoilers.',
  path: '/discover',
})

const MOODS = [
  { label: 'Wind down', query: 'intensity=2&adventure=3' },
  { label: 'Keep me on edge', query: 'intensity=9' },
  { label: 'Something short', query: 'runtime=2' },
  { label: 'A big adventure', query: 'runtime=9&adventure=8' },
  { label: 'Surprise me', query: 'adventure=10' },
]

const GENRE_ROWS = [
  { id: 18, label: 'Drama', guide: 'best-drama-movies' },
  { id: 53, label: 'Thriller', guide: 'best-thriller-movies' },
  { id: 878, label: 'Science Fiction', guide: 'best-sci-fi-movies' },
  { id: 35, label: 'Comedy', guide: 'best-comedy-movies' },
]

function guideLink(slug: string) {
  const guide = getMovieGuide(slug)
  return guide ? { href: guidePath(guide), label: `See the full list: ${guide.label.toLowerCase()}` } : undefined
}

export default async function DiscoverPage() {
  // Parallel fetch all sections — each fails gracefully
  const [trending, popular, topRated, nowPlaying, hidden, ...genreResults] =
    await Promise.allSettled([
      getTrendingMovies('week'),
      getPopularMovies(),
      getTopRatedMovies(),
      getNowPlaying(),
      getHiddenGems(),
      ...GENRE_ROWS.map(g => getMoviesByGenre(g.id)),
    ])

  function movies(result: PromiseSettledResult<{ results: TMDbMovie[] }>) {
    return result.status === 'fulfilled' ? result.value.results : []
  }

  // A title gets one editorial home on this page. This prevents Trending,
  // Popular, and genre rows from becoming minor reshuffles of the same films.
  const seenMovieIds = new Set<number>()
  const shelfLimit = 10
  const trendingMovies = curateDistinctMovieShelf(movies(trending), seenMovieIds, {
    limit: shelfLimit,
    minVoteCount: 50,
  })
  const popularMovies = curateDistinctMovieShelf(movies(popular), seenMovieIds, {
    limit: shelfLimit,
    minVoteCount: 200,
  })
  const nowPlayingMovies = curateDistinctMovieShelf(movies(nowPlaying), seenMovieIds, {
    limit: shelfLimit,
    minVoteCount: 15,
  })
  const topRatedMovies = curateDistinctMovieShelf(movies(topRated), seenMovieIds, {
    limit: shelfLimit,
    minVoteCount: 2_000,
    minRating: 7.2,
  })
  const hiddenGemMovies = curateDistinctMovieShelf(movies(hidden), seenMovieIds, {
    limit: shelfLimit,
    minVoteCount: 100,
    maxVoteCount: 2_000,
    minRating: 7,
    minPopularity: 2,
    maxPopularity: 35,
  })
  const genreMovies = GENRE_ROWS.map((_, index) => curateDistinctMovieShelf(
    movies(genreResults[index]),
    seenMovieIds,
    { limit: shelfLimit, minVoteCount: 100, minRating: 5.5 },
  ))

  const sections: Array<{
    title: string
    description?: string
    movies: TMDbMovie[]
    link?: { href: string; label: string }
  }> = [
    { title: 'Trending this week', movies: trendingMovies },
    { title: 'Popular now', movies: popularMovies },
    { title: 'Now in theatres', movies: nowPlayingMovies, link: guideLink('new-movies') },
    { title: 'Top rated all time', description: 'Acclaimed by thousands', movies: topRatedMovies, link: guideLink('best-movies-of-all-time') },
    { title: 'Hidden gems', description: 'Highly rated, underseen', movies: hiddenGemMovies, link: guideLink('hidden-gem-movies') },
    ...GENRE_ROWS.map((genre, index) => ({
      title: genre.label,
      movies: genreMovies[index],
      link: guideLink(genre.guide),
    })),
  ].filter(section => section.movies.length >= 4)

  // Keep every gallery film in the accessible, two-dimensional catalog too.
  function galleryFilm(movie: TMDbMovie): GalleryFilm {
    return {
      id: movie.id,
      title: movie.title,
      posterPath: movie.poster_path,
      backdrop: movie.backdrop_path,
      genres: (movie.genre_ids ?? []).map(id => GENRE_NAMES[id]).filter(Boolean).slice(0, 2),
      year: formatYear(movie.release_date),
      rating: movie.vote_average > 0 ? formatRating(movie.vote_average) : null,
    }
  }

  const rooms = sections.map(section => ({
    title: section.title,
    films: section.movies.map(galleryFilm),
  }))
  const exhibitions = rooms.length ? rooms : permanentCollection
  const rails = sections.length ? sections : permanentCollection.map(room => ({
    title: room.title,
    movies: room.films.map(film => ({
      id: film.id, title: film.title, release_date: film.year,
      poster_path: film.posterPath, backdrop_path: film.backdrop,
    })),
  }))

  return (
    <div data-public-page="" className="min-w-0 bg-[#090909] pb-20">
      <h1 className="sr-only">Discover movies</h1>
      <DiscoverModes rooms={exhibitions} more={
        <div className="mx-auto mt-14 w-[89%] max-w-[1500px]">
          <div className="space-y-12 lg:space-y-20">
            {rails.slice(1).map(section => <DiscoverSection key={section.title} {...section} />)}
            {sections.length === 0 && (
              <EmptyState
                title="More movies could not load"
                description="We could not reach the movie catalog. Try again, or search for a specific title."
                action={<Button href="/discover">Try again</Button>}
              />
            )}
          </div>

          <div className="mt-16 grid gap-6 border-t border-white/15 pt-10 sm:grid-cols-2">
            <Link href="/find" className="group">
              <h2 className="font-display text-2xl">What was that movie? →</h2>
              <p className="mt-2 text-ns-muted">Describe a scene to find the title.</p>
            </Link>
            <Link href="/blend" className="group">
              <h2 className="font-display text-2xl">Film Blend →</h2>
              <p className="mt-2 text-ns-muted">Find a movie that connects two favorites.</p>
            </Link>
          </div>
          <p className="ns-reveal mt-14 max-w-2xl text-base leading-relaxed text-ns-muted lg:mt-20">
            Looking for a personal starting point?{' '}
            <Link
              href="/movie-recommendations"
              className="font-semibold text-ns-text underline decoration-ns-border-strong underline-offset-4 transition-colors hover:decoration-ns-text"
            >
              Learn how to find movie recommendations for your taste.
            </Link>
          </p>
        </div>
      }>
        <div className="mx-auto w-[89%] max-w-[1500px]">
          <div className="mt-5 sm:w-64 xl:hidden"><SearchModal enableShortcut={false} /></div>
          <nav id="catalog" aria-label="Browse movies" className="scroll-mt-20 flex items-center gap-6 overflow-x-auto whitespace-nowrap py-6 text-sm font-semibold text-ns-muted sm:gap-9">
            <Link href="#moods" className="py-2 text-white">By mood</Link>
            {rails.map(section => (
              <Link key={section.title} href={`#rail-${section.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                className="py-2 transition-colors hover:text-white">{section.title}</Link>
            ))}
            <Link href="/my-recommendations#tonight" className="py-2 text-white">For you ↗</Link>
          </nav>

          <div className="space-y-12 lg:space-y-20">
            {rails.slice(0, 1).map(section => <DiscoverSection key={section.title} {...section} />)}
            <section id="moods" className="scroll-mt-24" aria-labelledby="moods-title">
              <h2 id="moods-title" className="font-display text-3xl sm:text-4xl">What fits tonight?</h2>
              <div className="mt-5 flex flex-wrap gap-3">
                {MOODS.map(({ label, query }) => (
                  <Link key={label} href={`/my-recommendations?${query}#tonight`}
                    className="rounded-full bg-white/10 px-5 py-3 font-semibold text-white transition-colors hover:bg-white hover:text-black">
                    {label}
                  </Link>
                ))}
              </div>
            </section>
          </div>
        </div>
      </DiscoverModes>
    </div>
  )
}
