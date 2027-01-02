import Link from 'next/link'
import Button from '@/components/ui/Button'
import DiscoverSection from '@/components/discover/DiscoverSection'
import JsonLd from '@/components/seo/JsonLd'
import { guidePath, MOVIE_GUIDES, TONIGHT_PICKS } from '@/lib/movie-guides'
import { curateDistinctMovieShelf } from '@/lib/movie-quality'
import { absoluteUrl, publicPageMetadata } from '@/lib/seo'
import { getTrendingMovies } from '@/services/tmdb'
import type { TMDbMovie } from '@/types'

export const metadata = publicPageMetadata({
  title: 'Movie Recommendations by Genre, Mood and Runtime',
  description: 'What should I watch tonight? Browse spoiler-free movie recommendations by genre, mood and runtime, or use Film Blend to find movies like two favorites.',
  path: '/movie-recommendations',
})

export const revalidate = 3600

const guideGroups = [
  { id: 'genre-guides', title: 'By genre', guides: MOVIE_GUIDES.filter(guide => guide.group === 'genre') },
  { id: 'occasion-guides', title: 'By time and mood', guides: MOVIE_GUIDES.filter(guide => guide.group === 'occasion') },
]

// The guides carry the page if the catalog is unavailable, so a failed feed
// hides this shelf rather than failing the page.
async function getWeeklyPicks(): Promise<TMDbMovie[]> {
  try {
    const { results } = await getTrendingMovies('week')
    return curateDistinctMovieShelf(results, new Set(), { limit: 12, minVoteCount: 200, minRating: 6.5 })
  } catch (error) {
    console.error('[movie-recommendations] weekly picks unavailable', error)
    return []
  }
}

const steps = [
  {
    title: 'Start with a movie you already love',
    text: 'Search for a favorite film and open its movie page. Compare its vibe and audience profile, then explore similar movies. This is a useful starting point when you want a familiar feeling without watching the same film again.',
    href: '/search',
    link: 'Search movies and people',
  },
  {
    title: 'Find a movie you both want to watch',
    text: 'Pick a favorite film each. Film Blend suggests movies similar to both picks. Set a runtime limit and give one film more weight if you want the results to lean toward it.',
    href: '/blend',
    link: 'Get recommendations based on two movies',
  },
  {
    title: 'Find a movie from a scene you remember',
    text: 'Describe a scene or a character and add the approximate release year. Once you recognize the title, use the similar movies on its page to choose what to watch next.',
    href: '/find',
    link: 'Find a movie by description',
  },
  {
    title: 'Pick a family movie with fewer surprises',
    text: 'Use the Family Movie Night filters to skip scary imagery, fighting or family distress. If bedtime is close, filter out movies longer than 90 minutes too.',
    href: '/discover#family-night',
    link: 'Choose a family movie',
  },
  {
    title: 'Build recommendations from your ratings',
    text: 'Create an account and rate movies you have seen. Your Movie DNA reflects patterns in your taste, and your ratings help shape personalized recommendations. Rate both favorites and films that did not work for you so your profile has a broader picture.',
    href: '/register',
    link: 'Build your Movie DNA',
  },
  {
    title: 'Browse movie lists made by other viewers',
    text: 'Open a public collection and look for a film you already know. If the other picks suit the same kind of evening, try one you haven’t seen. Each list links to the individual movie pages.',
    href: '/collections',
    link: 'Explore community movie lists',
  },
  {
    title: 'Keep a shortlist for movie night',
    text: 'Save interesting films to your watchlist as you browse. When it is time to choose, you have a list of movies you already want to see. Signed-in members can also use the Movie Night Picker to plan with friends using shared taste signals.',
    href: '/movie-night',
    link: 'Plan a movie night',
  },
]

const questions = [
  {
    question: 'How can I get movie recommendations by mood?',
    answer: 'Open Ask Lumi and describe the kind of evening you want. Try “Something cozy under 90 minutes” for a short, gentle film or “More like Arrival” for movies similar to a favorite.',
  },
  {
    question: 'Can I browse movies without an account?',
    answer: 'Yes. Discover, search, and individual movie pages are public. Create an account to save a watchlist, rate films, and build personalized recommendations.',
  },
  {
    question: 'How do the spoiler controls work?',
    answer: 'Movie pages start in Safe mode, which shows an automatically shortened premise while keeping cast and trailers hidden. Blind mode hides the premise too. Standard mode reveals the full synopsis, cast, and available trailers. Automatically shortened text can still contain spoilers, so choose Blind mode when you want to know as little as possible.',
  },
  {
    question: 'What is Movie DNA?',
    answer: 'Movie DNA is your movie taste profile. It uses the films you rate to describe patterns in what you enjoy and support personalized recommendations. Adding more ratings gives the profile more evidence to work with.',
  },
  {
    question: 'Does NoSpoilers show where a movie is available?',
    answer: 'Movie pages show viewing options when provider information is available for your region. Availability varies by film and country; check the provider for current access and pricing.',
  },
]

export default async function MovieRecommendationsPage() {
  const picks = await getWeeklyPicks()

  return (
    <div data-public-page="" className="mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6 sm:pt-16 lg:pb-24">
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            url: absoluteUrl('/movie-recommendations'),
            name: 'Movie recommendations without spoilers',
            isPartOf: { '@id': absoluteUrl('/#website') },
            mainEntity: {
              '@type': 'ItemList',
              name: 'Browse movie recommendations',
              numberOfItems: MOVIE_GUIDES.length,
              itemListElement: guideGroups.flatMap(group => group.guides).map((guide, index) => ({
                '@type': 'ListItem',
                position: index + 1,
                name: guide.label,
                url: absoluteUrl(guidePath(guide)),
              })),
            },
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'NoSpoilers', item: absoluteUrl('/') },
              { '@type': 'ListItem', position: 2, name: 'Movie recommendations', item: absoluteUrl('/movie-recommendations') },
            ],
          },
          {
            '@type': 'ItemList',
            name: 'What should I watch tonight?',
            numberOfItems: TONIGHT_PICKS.length,
            itemListElement: TONIGHT_PICKS.map((movie, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              name: movie.title,
              url: absoluteUrl(`/movie/${movie.id}`),
            })),
          },
          ...(picks.length > 0 ? [{
            '@type': 'ItemList',
            name: 'Popular picks this week',
            numberOfItems: picks.length,
            itemListElement: picks.map((movie, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              name: movie.title,
              url: absoluteUrl(`/movie/${movie.id}`),
            })),
          }] : []),
        ],
      }} />
      <header className="max-w-4xl">
        <h1 className="font-display text-5xl text-ns-text sm:text-6xl lg:text-7xl">
          Movie recommendations without spoilers
        </h1>
        <h2 className="mt-6 font-heading text-2xl font-bold text-ns-text">What should I watch tonight?</h2>
        <ul className="mt-3 space-y-2 text-lg leading-relaxed text-ns-muted">
          {TONIGHT_PICKS.map(movie => (
            <li key={movie.id}>
              <Link className="font-semibold text-ns-text underline decoration-ns-border-strong underline-offset-4 hover:decoration-ns-text" href={`/movie/${movie.id}`} prefetch={false}>
                {movie.title}
              </Link>{' '}for {movie.reason}.
            </li>
          ))}
        </ul>
        <Button href="/discover" size="lg" className="mt-8 w-full sm:w-auto">
          Find your next movie
        </Button>
      </header>

      <section aria-labelledby="browse-guides" className="mt-14 lg:mt-20">
        <h2 id="browse-guides" className="font-display text-4xl text-ns-text sm:text-5xl">
          Browse movie recommendations
        </h2>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-ns-muted">
          Compare titles, release years and audience scores without reading a plot summary. Each guide explains how it ranks its picks.
        </p>
        <div className="mt-8 grid gap-10 lg:grid-cols-2 lg:gap-16">
          {guideGroups.map(group => (
            <div key={group.id}>
              <h3 id={group.id} className="font-heading text-xl font-bold text-ns-text">{group.title}</h3>
              <ul aria-labelledby={group.id} className="mt-3 divide-y divide-ns-border">
                {group.guides.map(guide => (
                  <li key={guide.slug}>
                    <Link
                      href={guidePath(guide)}
                      prefetch={false}
                      className="group flex min-h-12 items-center justify-between gap-4 py-2 text-base font-semibold text-ns-text transition-colors hover:text-ns-secondary-readable"
                    >
                      {guide.label}
                      <span aria-hidden="true" className="text-ns-subtle transition-colors group-hover:text-ns-secondary-readable">→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {picks.length > 0 && (
        <div className="mt-14 lg:mt-20">
          <DiscoverSection
            title="Popular picks this week"
            description="Trending films with strong audience scores."
            movies={picks}
          />
        </div>
      )}

      <section
        aria-labelledby="choose-a-movie"
        className="mt-14 grid gap-8 rounded-3xl bg-ns-surface p-7 sm:p-10 lg:mt-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:p-14"
      >
        <h2 id="choose-a-movie" className="ns-reveal font-display text-4xl text-ns-text sm:text-5xl lg:sticky lg:top-24 lg:self-start">
          How to find a movie you will enjoy
        </h2>
        <ol className="divide-y divide-ns-border">
          {steps.map((step, index) => (
            <li
              key={step.title}
              className="ns-reveal py-7 first:pt-0 last:pb-0"
              style={{ '--i': index } as React.CSSProperties}
            >
              <h3 className="font-heading text-2xl font-bold text-ns-text">{step.title}</h3>
              <p className="mt-2 text-base leading-relaxed text-ns-muted">{step.text}</p>
              <Link
                href={step.href}
                className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-ns-text underline decoration-ns-border-strong underline-offset-4 transition-colors hover:decoration-ns-text"
              >
                {step.link} <span aria-hidden="true" className="ml-1">→</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="recommendation-questions"
        className="mt-14 grid gap-8 lg:mt-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:px-14"
      >
        <h2 id="recommendation-questions" className="ns-reveal font-display text-4xl text-ns-text sm:text-5xl lg:sticky lg:top-24 lg:self-start">
          Questions about finding your next watch
        </h2>
        <div className="divide-y divide-ns-border">
          {questions.map((item, index) => (
            <div key={item.question} className="ns-reveal py-6 first:pt-0" style={{ '--i': index } as React.CSSProperties}>
              <h3 className="font-heading text-xl font-bold text-ns-text">{item.question}</h3>
              <p className="mt-2 text-base leading-relaxed text-ns-muted">{item.answer}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
