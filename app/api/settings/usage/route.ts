import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const optOut = await prisma.usageOptOut.findUnique({ where: { userId: session.user.id } })
  return Response.json({ enabled: !optOut }, { headers: { 'Cache-Control': 'private, no-store' } })
}

/** Turning analytics off also deletes the usage events already stored for the member. */
export async function PUT(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (typeof body?.enabled !== 'boolean') return Response.json({ error: 'Invalid setting.' }, { status: 400 })
  const userId = session.user.id
  if (body.enabled) await prisma.usageOptOut.deleteMany({ where: { userId } })
  else {
    // Opt out first, so an event arriving in between is refused, then clear.
    await prisma.usageOptOut.upsert({ where: { userId }, create: { userId }, update: {} })
    await prisma.$transaction([
      prisma.usageEvent.deleteMany({ where: { userId } }),
      prisma.recommendationExposure.deleteMany({ where: { userId } }),
    ])
  }
  return Response.json({ enabled: body.enabled })
}
