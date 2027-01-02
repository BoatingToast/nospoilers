import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { cutoff, signalLabels } from '@/services/lumi-research'

const headers = { 'Cache-Control': 'private, no-store' }

export async function GET() {
  const userId = (await getServerSession(authOptions))?.user.id
  if (!userId) return new Response(null, { status: 401 })
  const where = { userId }
  const memory = await prisma.lumiMemory.findUnique({ where, select: { researchSince: true } })
  const since = memory?.researchSince
  const rows = since ? await prisma.lumiSignal.findMany({
    where: { userId, lastAt: { gte: new Date(Math.max(since.getTime(), cutoff().getTime())) } },
    select: { key: true }, orderBy: { lastAt: 'desc' },
  }) : []
  return Response.json({ since, labels: rows.map(row => signalLabels[row.key]).filter(Boolean) }, { headers })
}

export async function POST(request: Request) {
  const userId = (await getServerSession(authOptions))?.user.id
  if (!userId) return new Response(null, { status: 401 })
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return new Response(null, { status: 415 })
  }
  const body = await request.json().catch(() => null)
  if (typeof body?.enabled !== 'boolean') return new Response(null, { status: 400 })
  const since = await prisma.$transaction(async db => {
    await db.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`
    const current = await db.lumiMemory.findUnique({ where: { userId } })
    const researchSince = body.enabled ? current?.researchSince ?? new Date() : null
    await db.lumiMemory.upsert({
      where: { userId }, create: { userId, researchSince }, update: { researchSince },
    })
    if (!body.enabled) await db.lumiSignal.deleteMany({ where: { userId } })
    return researchSince
  })
  return Response.json({ since }, { headers })
}
