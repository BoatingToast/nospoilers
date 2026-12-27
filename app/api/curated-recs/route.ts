import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getCuratedRecs } from '@/services/curated-recs'
import { parseRecommendationMood } from '@/lib/recommendation-preferences'
import { enforceRateLimit } from '@/lib/rate-limit'

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const limited = await enforceRateLimit(req, {
    scope: 'curated-recommendations',
    identifier: `user:${session.user.id}`,
    limit: 12,
    windowMs: 60 * 1000,
  })
  if (limited) return limited

  try {
    const mood = parseRecommendationMood(new URL(req.url).searchParams)
    // Browser privacy signals switch recording off, as they do for analytics.
    const record = req.headers.get('sec-gpc') !== '1' && req.headers.get('dnt') !== '1'
    const groups = await getCuratedRecs(session.user.id, mood, { record })
    return NextResponse.json(groups, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('curated-recs error:', err)
    return NextResponse.json(
      { error: 'Recommendations are temporarily unavailable.' },
      { status: 503 },
    )
  }
}
