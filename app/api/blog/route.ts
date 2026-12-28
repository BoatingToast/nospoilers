import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { requireSameOrigin } from '@/lib/audience-engine'
import { BlogError } from '@/lib/blog'
import { enforceRateLimit } from '@/lib/rate-limit'
import { savePost } from '@/services/blog'

export async function POST(request: Request) {
  try { requireSameOrigin(request) } catch {
    return Response.json({ error: 'Open the editor on this site.' }, { status: 403 })
  }
  const user = (await getServerSession(authOptions))?.user
  if (!user?.id) return Response.json({ error: 'Sign in again to save your work.' }, { status: 401 })
  if (!request.headers.get('content-type')?.includes('application/json'))
    return Response.json({ error: 'Expected JSON.' }, { status: 415 })
  const limited = await enforceRateLimit(request, {
    scope: 'blog-write', identifier: user.id, limit: 60, windowMs: 60_000,
  })
  if (limited) return limited
  try {
    const body = await request.text()
    if (body.length > 200000) throw new BlogError('This post is too long. Split it into two posts.')
    const input = JSON.parse(body)
    if (input?.revision === 0 || input?.action === 'publish') {
      const capped = await enforceRateLimit(request, {
        scope: 'blog-issue', identifier: user.id, limit: 40, windowMs: 86400000,
      })
      if (capped) return capped
    }
    const saved = await savePost(user.id, input)
    if (!saved) return Response.json({ error: 'This version has changed. Copy your edits before reloading.' }, { status: 409 })
    return Response.json(saved, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof BlogError || error instanceof SyntaxError)
      return Response.json({ error: error instanceof BlogError ? error.message : 'Check the post format.' }, { status: 400 })
    return Response.json({ error: 'Save failed. Your edits are still here. Try again.' }, { status: 503 })
  }
}
