import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import type { WatchStatus } from '@/types'
import { getWatchlist, addToWatchlist, getWatchlistStats } from '@/services/watchlist'

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const status = searchParams.get('status')
  if (status !== null && !['all', 'want_to_watch', 'watching', 'watched'].includes(status)) {
    return NextResponse.json({ error: 'Invalid watch status' }, { status: 400 })
  }
  const sortBy  = searchParams.get('sortBy') ?? 'addedAt'
  const withStats = searchParams.get('stats') === 'true'

  const [items, stats] = await Promise.all([
    getWatchlist(session.user.id, { status: status as WatchStatus | 'all' | null ?? undefined, sortBy }),
    withStats ? getWatchlistStats(session.user.id) : null,
  ])

  return NextResponse.json({ items, stats })
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    const { tmdbId, title, posterPath, releaseDate, genreIds, runtime, voteAverage, matchScore, status } = body
    if (!Number.isInteger(tmdbId) || tmdbId <= 0 || tmdbId > 2147483647 || typeof title !== 'string' || !title.trim() || title.length > 300) {
      return NextResponse.json({ error: 'Provide a valid movie id and title' }, { status: 400 })
    }
    if (status !== undefined && !['want_to_watch', 'watching', 'watched'].includes(status)) {
      return NextResponse.json({ error: 'Invalid watch status' }, { status: 400 })
    }

    const item = await addToWatchlist(session.user.id, {
      tmdbId, title: title.trim(),
      posterPath: typeof posterPath === 'string' ? posterPath.slice(0, 500) : null,
      releaseDate: typeof releaseDate === 'string' ? releaseDate.slice(0, 32) : null,
      genreIds: Array.isArray(genreIds) ? genreIds.filter(value => Number.isInteger(value) && value > 0 && value <= 2147483647).slice(0, 50) : [],
      runtime: Number.isInteger(runtime) && runtime >= 0 && runtime <= 2147483647 ? runtime : null,
      voteAverage: Number.isFinite(voteAverage) ? voteAverage : null,
      matchScore: Number.isInteger(matchScore) && matchScore >= 0 && matchScore <= 100 ? matchScore : null,
    }, status ?? 'want_to_watch')

    return NextResponse.json(item)
  } catch (error) {
    console.error('[watchlist-add]', error instanceof Error ? error.name : 'UnknownError')
    return NextResponse.json({ error: 'Failed to add to watchlist' }, { status: 500 })
  }
}
