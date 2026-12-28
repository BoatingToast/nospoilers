import { NextRequest, NextResponse } from 'next/server'
import { roomChoice } from '@/services/movie-night-live'
import { movieNightApiError } from '@/lib/movie-night-api'
import { enforceRateLimit } from '@/lib/rate-limit'
import { getMovieNightToken } from '@/lib/movie-night-session'

type Params = { params: Promise<{ code: string }> }

export async function POST(req: NextRequest, { params }: Params) {
  const { code } = await params
  const token = getMovieNightToken(req, code)
  if (!token) return NextResponse.json({ error: 'Join this room before voting' }, { status: 401 })

  const limited = await enforceRateLimit(req, {
    scope: `movie-night-choice:${code}`,
    identifier: `participant:${token.slice(0, 16)}`,
    limit: 40,
    windowMs: 60 * 1000,
  })
  if (limited) return limited

  try {
    const body = await req.json() as { candidateId?: string; action?: string }
    if (typeof body.action !== 'string' || typeof body.candidateId !== 'string') {
      return NextResponse.json({ error: 'Choose a room action' }, { status: 400 })
    }
    await roomChoice(code, token, body.action, body.candidateId)
    return NextResponse.json({ ok: true })
  } catch (error) {
    return movieNightApiError(error, '[POST /api/movie-night/rooms/:code/choice]', 'Could not save the vote')
  }
}
