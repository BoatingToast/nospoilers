import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { tastes } from '@/lib/lumi'
import type { TwinData } from '@/lib/lumi-twin'

export async function GET() {
  const userId = (await getServerSession(authOptions))?.user.id
  if (!userId) return new Response(null, { status: 401 })

  const [queue, ratings, memory] = await Promise.all([
    prisma.watchlistItem.findMany({
      where: { userId, status: 'want_to_watch' },
      select: { tmdbId: true, title: true, genreIds: true, runtime: true },
    }),
    prisma.movieRating.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 150,
      select: { tmdbId: true, genreIds: true, score: true },
    }),
    prisma.lumiMemory.findUnique({ where: { userId }, select: { preferences: true } }),
  ])
  const rated = new Set(ratings.map(item => item.tmdbId))
  const preferences = (memory?.preferences ?? []).flatMap(key => {
    const genre = tastes[key.replace(/^-/, '') as keyof typeof tastes]
    if (typeof genre !== 'number') return []
    return [key.startsWith('-') ? -genre : genre]
  })
  const data: TwinData = {
    queue: queue.filter(item => !rated.has(item.tmdbId)),
    ratings: ratings.map(({ score, genreIds }) => ({ score, genreIds })),
    preferences,
  }
  return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
}
