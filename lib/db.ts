import { PrismaClient } from '@prisma/client'

const RETRIES = 3

function withConnectTimeout(url: string | undefined) {
  if (!url || url.includes('connect_timeout=')) return url
  return url + (url.includes('?') ? '&' : '?') + 'connect_timeout=15'
}

function createClient(url: string | undefined) {
  const client = new PrismaClient({
    datasourceUrl: withConnectTimeout(url),
    log: process.env.PRISMA_QUERY_LOG === 'true' ? ['query', 'error', 'warn'] : ['error', 'warn'],
  })

  // P1001/P1002: database unreachable / timed out (Neon waking from suspend).
  // $use keeps the PrismaClient type intact, unlike $extends.
  client.$use(async (params, next) => {
    // Retrying an ambiguous write can duplicate work. Stagger reconnects across replicas.
    if (params.runInTransaction || !['findUnique', 'findFirst', 'findMany', 'count', 'aggregate', 'groupBy'].includes(params.action)) {
      return next(params)
    }
    for (let attempt = 1; ; attempt++) {
      try {
        return await next(params)
      } catch (err) {
        const code = (err as { code?: string }).code
        if (attempt >= RETRIES || (code !== 'P1001' && code !== 'P1002')) throw err
        await new Promise(r => setTimeout(r, 1000 * attempt + Math.floor(Math.random() * 500)))
      }
    }
  })

  return client
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; reporting?: PrismaClient }

export const prisma = globalForPrisma.prisma ?? createClient(process.env.DATABASE_URL)

globalForPrisma.prisma = prisma

// Only aggregate dashboards may tolerate replica lag. Keep permissions and account reads on primary.
export const reporting = process.env.REPORTING_DATABASE_URL
  ? (globalForPrisma.reporting ??= createClient(process.env.REPORTING_DATABASE_URL))
  : prisma
