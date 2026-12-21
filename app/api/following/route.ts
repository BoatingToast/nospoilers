import { NextRequest, NextResponse } from 'next/server'
import { getToken } from '@/lib/get-auth-token'
import { boundedInteger } from '@/lib/request-limits'
import { getSocialList, type SocialSort } from '@/services/social-list'

export async function GET(req: NextRequest) {
  const token = await getToken({ req })
  if (!token?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const params = req.nextUrl.searchParams
  const requestedSort = params.get('sort')
  const sort: SocialSort = requestedSort === 'oldest' || requestedSort === 'alpha' || requestedSort === 'match' || requestedSort === 'newest'
    ? requestedSort : 'newest'
  const result = await getSocialList({
    userId: token.id as string, mode: 'following', sort,
    search: params.get('search')?.trim().slice(0, 200) ?? '',
    onlyFriends: params.get('onlyFriends') === 'true',
    limit: boundedInteger(params.get('limit'), 25, 100), cursor: params.get('cursor'),
  })
  return NextResponse.json(result)
}
