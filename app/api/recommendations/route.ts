import { boundedInteger } from '@/lib/request-limits'
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getRecommendations } from '@/services/recommendations'

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const page = boundedInteger(searchParams.get('page'), 1, 10_000)
  const limit = boundedInteger(searchParams.get('limit'), 10, 20)

  try {
    const result = await getRecommendations(session.user.id, page, limit)

    return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[recommendations/GET]', error)
    return NextResponse.json({ error: 'Failed to load recommendations.' }, { status: 500 })
  }
}
