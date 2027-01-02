import { parseRecommendationMood } from '@/lib/recommendation-preferences'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import type { Metadata } from 'next'
import RecommendationCenterClient from '@/components/recommendations/RecommendationCenterClient'

export const metadata: Metadata = {
  title: 'Recommendation Center',
  description: 'Your personalised movie recommendations powered by Movie DNA.',
}

export default async function MyRecommendationsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await getServerSession(authOptions)
  const params = await searchParams
  const query = new URLSearchParams()
  for (const key of ['intensity', 'runtime', 'adventure']) {
    const value = params[key]
    if (typeof value === 'string') query.set(key, value)
  }
  if (!session) {
    const destination = query.size ? `/my-recommendations?${query}#tonight` : '/my-recommendations'
    redirect(`/login?callbackUrl=${encodeURIComponent(destination)}`)
  }

  const initialMood = parseRecommendationMood(query)
  return <RecommendationCenterClient key={query.toString()} initialMood={initialMood} />
}
