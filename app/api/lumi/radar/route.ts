import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { enforceRateLimit } from '@/lib/rate-limit'
import { listRadars, refreshRadar, saveRadar } from '@/services/lumi-radar'

const headers = { 'Cache-Control': 'private, no-store' }

export async function GET() {
  const userId = (await getServerSession(authOptions))?.user.id
  if (!userId) return new Response(null, { status: 401 })
  return Response.json(await listRadars(userId), { headers })
}

export async function POST(request: Request) {
  const userId = (await getServerSession(authOptions))?.user.id
  if (!userId) return new Response(null, { status: 401 })
  const limited = await enforceRateLimit(request, { scope: 'lumi-radar', identifier: userId, limit: 20, windowMs: 600000 })
  if (limited) return limited
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return new Response(null, { status: 415 })
  }
  const body = await request.json().catch(() => null)
  if (body?.action === 'save' && Array.isArray(body.brief?.tastes) && Array.isArray(body.seen)) {
    const ids = body.seen.filter((id: number) => Number.isInteger(id) && id > 0 && id < 2147483647).slice(-120)
    const state = await saveRadar(userId, body.brief, ids)
    return Response.json({ state }, { headers })
  }
  if (typeof body?.id !== 'string' || !['pause', 'resume', 'delete', 'check'].includes(body.action)) {
    return new Response(null, { status: 400 })
  }
  const where = { userId, id: body.id }
  if (body.action === 'delete') {
    await prisma.lumiRadar.deleteMany({ where })
  } else if (body.action === 'check') {
    const rule = await prisma.lumiRadar.findFirst({ where: { ...where, paused: false } })
    if (!rule) return new Response(null, { status: 404 })
    const now = new Date()
    if (rule.nextCheck > now) return Response.json({ state: 'checked' }, { headers })
    await refreshRadar(rule, now)
  } else {
    await prisma.lumiRadar.updateMany({ where, data: { paused: body.action === 'pause' } })
  }
  return Response.json({ state: 'ok' }, { headers })
}
