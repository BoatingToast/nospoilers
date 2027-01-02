import { publicPageMetadata } from '@/lib/seo'
import Link from 'next/link'
import PageHeader from '@/components/ui/PageHeader'
import FilmBlend from './FilmBlend'

export const metadata = publicPageMetadata({
  title: 'Film Blend — Find Movies Like Two Favorites',
  description: 'Get spoiler-free movie recommendations based on two movies you love. Adjust the balance between them, set a runtime limit and skip films you’ve seen.',
  path: '/blend',
})

export default async function BlendPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const initial = new URLSearchParams()
  for (const key of ['a', 'b', 'minutes', 'weight', 'solo']) {
    const value = params[key]
    if (typeof value === 'string' && /^\d{1,9}$/.test(value)) initial.set(key, value)
  }
  return (
    <div data-public-page="" className="mx-auto max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
      <Link className="mb-6 inline-block text-sm text-ns-muted hover:text-ns-text" href="/discover">← Discover</Link>
      <PageHeader title="Film Blend" description="Pick two films you love. Find a third that connects them, without reading the plot." />
      <FilmBlend key={initial.toString()} initial={initial.toString()} />
      <section className="mt-12 max-w-2xl space-y-4 border-t border-ns-border pt-8 leading-relaxed text-ns-muted">
        <h2 className="font-display text-3xl text-ns-text">How do I find movies similar to two favorites?</h2>
        <p>
          Choose one movie each and start with an even split. For example, try The Matrix and Inception
          if you both enjoy sci-fi action. Move the slider toward the film you want the recommendations
          to resemble more closely.
        </p>
        <p>
          Set a maximum runtime of 90, 120 or 150 minutes, then skip any movies you’ve already seen.
          If you only remember a scene from one of your picks,{' '}
          <Link href="/find" className="font-semibold text-ns-text underline underline-offset-4">find the movie by description</Link>.
        </p>
        <Link href="/movie-recommendations" className="inline-block font-semibold text-ns-secondary-readable hover:underline">
          Browse movie recommendations by genre and mood →
        </Link>
      </section>
    </div>
  )
}
