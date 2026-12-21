import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { enforceRateLimit } from '@/lib/rate-limit'
import { authOptions } from '@/lib/auth'
import { getRatingBasedRecs } from '@/services/rating-recs'

// GET /api/recommendations/rating-recs
// Returns up to 12 "Based On Your Ratings" recommendations.
export async function GET(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const limited = await enforceRateLimit(request, {
    scope: 'recommendations-by-rating', identifier: `user:${session.user.id}`, limit: 20, windowMs: 60_000,
  })
  if (limited) return limited

  try {
    const recs = await getRatingBasedRecs(session.user.id)
    return NextResponse.json({ recs }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('[rating-recs] error:', err)
    return NextResponse.json({ error: 'Recommendations are temporarily unavailable.' }, { status: 503 })
  }
}
