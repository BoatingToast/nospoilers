import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { enforceRateLimit } from '@/lib/rate-limit'
import { getRecPersonas } from '@/services/rec-personas'

export async function GET(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const limited = await enforceRateLimit(request, {
    scope: 'recommendation-personas', identifier: `user:${session.user.id}`, limit: 20, windowMs: 60_000,
  })
  if (limited) return limited

  try {
    const personas = await getRecPersonas(session.user.id)
    return NextResponse.json(personas, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[recommendation-personas]', error)
    return NextResponse.json({ error: 'Recommendations are temporarily unavailable.' }, { status: 503 })
  }
}
