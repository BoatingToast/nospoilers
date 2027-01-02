import { prisma } from '@/lib/db'

export const runtime = 'nodejs'

/** Readiness probe for deployment tooling. Never returns infrastructure details. */
export async function GET() {
  const headers = { 'Cache-Control': 'no-store' }
  try {
    await prisma.$queryRaw`SELECT 1 FROM "User" LIMIT 1`
    await prisma.$queryRaw`SELECT m."researchSince", m."preferences", p."plan", p."expiresAt"
      FROM "LumiMemory" m LEFT JOIN "LumiProposal" p ON m."userId" = p."userId" LIMIT 0`
    await prisma.$queryRaw`SELECT "filter", "seen", "matches" FROM "LumiRadar" LIMIT 0`
    await prisma.$queryRaw`SELECT s."key", s."lastAt", r."genreIds" FROM "LumiSignal" s LEFT JOIN "Recommendation" r ON s."userId" = r."userId" LIMIT 0`
    return Response.json({ status: 'ok' }, { headers })
  } catch (error) {
    console.error('[health] database unavailable', error instanceof Error ? error.name : 'Unknown error')
    return Response.json({ status: 'unavailable' }, { status: 503, headers })
  }
}
