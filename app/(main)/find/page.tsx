import { publicPageMetadata } from '@/lib/seo'
import Link from 'next/link'
import MovieFinder from './MovieFinder'

export const metadata = publicPageMetadata({
  title: 'Find a Movie by Description or Scene',
  description: 'Forgot the title? Describe a scene, character or place and add an approximate year. Search for a movie by description without reading plot summaries.',
  path: '/find',
})

export default function FindPage() {
  return (
    <div data-public-page="" className="mx-auto max-w-5xl px-4 pb-24 pt-8 sm:px-6 sm:pt-14">
      <Link href="/search" className="text-sm text-ns-muted hover:text-ns-text">← Search by title or person</Link>
      <h1 className="mt-6 font-display text-5xl leading-tight text-ns-text sm:text-6xl">What was that movie?</h1>
      <p className="mt-3 max-w-2xl text-lg leading-relaxed text-ns-muted">
        Describe a scene to find a movie without knowing its title. Include a distinctive object, setting or sound.
        If you remember roughly when the film came out, add the year to narrow the matches.
      </p>
      <MovieFinder />
      <details className="mt-10 max-w-3xl text-sm leading-relaxed text-ns-muted">
        <summary className="cursor-pointer text-ns-text">How the search works and where the data comes from</summary>
        <p className="mt-3">A MiniLM model compares your description with scenes in our index. We also look for specific words,
          credits and related topics across 40,000 films. Scene coverage varies, especially for recent releases.
          Searches run on our server. Only movie IDs go to the poster provider.</p>
        <p className="mt-3">Our index adapts work by English Wikipedia contributors, including the
          {' '}<a className="underline" href="https://www.kaggle.com/datasets/jrobischon/wikipedia-movie-plots">Wikipedia Movie Plots collection</a>.
          We converted text into search terms and scene vectors. The adapted index is available under
          {' '}<a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
          Article credits appear under each match. Film metadata and reading patterns come from Wikidata and Wikimedia clickstream.</p>
      </details>
      <p className="mt-8 max-w-2xl leading-relaxed text-ns-muted">
        Once you find the title, open its movie page and look for “Movies like” to see similar films.
        For a match based on two favorites, try{' '}
        <Link href="/blend" className="font-semibold text-ns-text underline underline-offset-4">Film Blend</Link>.
      </p>
    </div>
  )
}
