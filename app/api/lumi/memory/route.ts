import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { mergeTastes, validTaste } from '@/lib/lumi'

export async function GET() {
  const userId = (await getServerSession(authOptions))?.user.id
  if (!userId) return new Response(null, { status: 401 })
  const memory = await prisma.lumiMemory.findUnique({ where: { userId } })
  return Response.json(memory?.preferences ?? [], { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: Request) {
  const userId = (await getServerSession(authOptions))?.user.id
  if (!userId) return new Response(null, { status: 401 })
  const body = await request.json().catch(() => null)
  if (!validTaste(body?.key) || !['save', 'forget'].includes(body.action)) {
    return new Response(null, { status: 400 })
  }
  // Serialize changes from multiple tabs, including the first save.
  const updated = await prisma.$transaction(async db => {
    await db.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`
    const current = await db.lumiMemory.findUnique({ where: { userId } })
    const previous = current?.preferences ?? []
    const preferences = body.action === 'save'
      ? mergeTastes(previous, [body.key]) : previous.filter(key => key !== body.key)
    return db.lumiMemory.upsert({ where: { userId }, create: { userId, preferences }, update: { preferences } })
  })
  return Response.json(updated.preferences)
}
