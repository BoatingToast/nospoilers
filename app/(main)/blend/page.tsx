import Link from 'next/link'
import PageHeader from '@/components/ui/PageHeader'
import FilmBlend from './FilmBlend'

export const metadata = {
  title: 'Film Blend',
  description: 'Pick two films and find a movie that connects them, without reading the plot.',
  robots: { index: false },
}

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
    <div className="mx-auto max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
      <Link className="mb-6 inline-block text-sm text-ns-muted hover:text-ns-text" href="/discover">← Discover</Link>
      <PageHeader title="Film Blend" description="Pick two films you love. Find a third that connects them, without reading the plot." />
      <FilmBlend key={initial.toString()} initial={initial.toString()} />
    </div>
  )
}
