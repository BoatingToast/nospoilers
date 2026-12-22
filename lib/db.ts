import { PrismaClient } from '@prisma/client'

function withConnectTimeout(url: string | undefined) {
  if (!url || url.includes('connect_timeout=')) return url
  return url + (url.includes('?') ? '&' : '?') + 'connect_timeout=15'
}

const RETRIES = 3

function createClient() {
  return new PrismaClient({
    datasourceUrl: withConnectTimeout(process.env.DATABASE_URL),
    log: process.env.PRISMA_QUERY_LOG === 'true' ? ['query', 'error', 'warn'] : ['error', 'warn'],
  }).$extends({
    query: {
      async $allOperations({ args, query }) {
        for (let attempt = 1; ; attempt++) {
          try {
            return await query(args)
          } catch (err) {
            const code = (err as { code?: string }).code
            // P1001/P1002: database unreachable / timed out (Neon waking from suspend)
            if (attempt >= RETRIES || (code !== 'P1001' && code !== 'P1002')) throw err
            await new Promise(r => setTimeout(r, 1000 * attempt))
          }
        }
      },
    },
  })
}

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient> }

export const prisma = globalForPrisma.prisma ?? createClient()

globalForPrisma.prisma = prisma
