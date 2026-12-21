import { boundedInteger } from '@/lib/request-limits'
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { Prisma } from '@prisma/client'
import { authOptions } from '@/lib/auth'
import { upsertRating, getUserRatings, getRatingStats } from '@/services/ratings'

// GET /api/ratings?page=1&limit=20&sort=date|score&stats=true
export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const statsOnly = searchParams.get('stats') === 'true'

  if (statsOnly) {
    const stats = await getRatingStats(session.user.id)
    return NextResponse.json({ stats })
  }

  const page = boundedInteger(searchParams.get('page'), 1, 10_000)
  const limit = boundedInteger(searchParams.get('limit'), 20, 100)
  const sortBy = (searchParams.get('sort') ?? 'date') as 'date' | 'score'

  const result = await getUserRatings(session.user.id, { page, limit, sortBy })
  return NextResponse.json(result)
}

// POST /api/ratings — create or update a rating
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const body = (await req.json()) as Record<string, unknown>

    const tmdbId = Number(body.tmdbId)
    const score = Number(body.score)
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const { posterPath, releaseDate, review, genreIds, runtime, voteAverage, voteCount, popularity, originalLanguage, budget, keywords } = body
    const storytelling = body.storytelling
    const characters = body.characters
    const entertainment = body.entertainment
    const emotion = body.emotion
    const complexity = body.complexity
    const suspense = body.suspense

    if (!Number.isInteger(tmdbId) || tmdbId <= 0 || tmdbId > 2147483647) {
      return NextResponse.json({ error: 'tmdbId must be a positive integer' }, { status: 400 })
    }
    if (!Number.isFinite(score) || score < 1 || score > 100) {
      return NextResponse.json({ error: 'score must be a number from 1 to 100' }, { status: 400 })
    }
    if (!title || title.length > 300) {
      return NextResponse.json({ error: 'title must be 1–300 characters' }, { status: 400 })
    }

    // Dimension ratings are 1–10 each and entirely optional
    const dimKeys = ['storytelling', 'characters', 'entertainment', 'emotion', 'complexity', 'suspense'] as const
    for (const key of dimKeys) {
      const val = body[key]
      const parsed = typeof val === 'string' ? Number(val) : val
      if (parsed !== null && parsed !== undefined && (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed < 1 || parsed > 10)) {
        return NextResponse.json({ error: `${key} must be between 1–10` }, { status: 400 })
      }
    }

    const rating = await upsertRating(session.user.id, {
      tmdbId,
      title,
      posterPath: typeof posterPath === 'string' || posterPath === null ? (posterPath ?? null) : null,
      releaseDate: typeof releaseDate === 'string' ? releaseDate : null,
      score,
      storytelling: storytelling === null || storytelling === undefined ? null : Math.round(Number(storytelling)),
      characters: characters === null || characters === undefined ? null : Math.round(Number(characters)),
      entertainment: entertainment === null || entertainment === undefined ? null : Math.round(Number(entertainment)),
      emotion: emotion === null || emotion === undefined ? null : Math.round(Number(emotion)),
      complexity: complexity === null || complexity === undefined ? null : Math.round(Number(complexity)),
      suspense: suspense === null || suspense === undefined ? null : Math.round(Number(suspense)),
      review: typeof review === 'string' ? review.trim().slice(0, 10_000) || null : null,
      genreIds: Array.isArray(genreIds)
        ? genreIds.map(value => Number(value)).filter(value => Number.isInteger(value) && value > 0 && value <= 2147483647).slice(0, 50)
        : undefined,
      runtime: typeof runtime === 'number' && Number.isInteger(runtime) && runtime >= 0 && runtime <= 2147483647 ? runtime : null,
      voteAverage: typeof voteAverage === 'number' && Number.isFinite(voteAverage) ? voteAverage : null,
      voteCount: typeof voteCount === 'number' && Number.isInteger(voteCount) && voteCount >= 0 && voteCount <= 2147483647 ? voteCount : null,
      popularity: typeof popularity === 'number' && Number.isFinite(popularity) ? popularity : null,
      originalLanguage: typeof originalLanguage === 'string' ? originalLanguage : null,
      budget: typeof budget === 'number' && Number.isInteger(budget) && budget >= 0 && budget <= 2147483647 ? budget : null,
      keywords: Array.isArray(keywords)
        ? keywords.filter((value): value is string => typeof value === 'string').slice(0, 100).map(value => value.slice(0, 200))
        : undefined,
    })

    return NextResponse.json({ rating })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      console.error('[ratings] prisma error', {
        code: error.code,
        meta: error.meta,
        userId: session?.user?.id ?? 'unknown',
      })
      return NextResponse.json({ error: 'Could not save your rating due to a database error.' }, { status: 500 })
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
    }
    console.error('[ratings] save failed', error)
    return NextResponse.json({ error: 'Could not save your rating right now. Please try again.' }, { status: 500 })
  }
}
