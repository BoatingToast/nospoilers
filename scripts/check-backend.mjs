import nextEnv from '@next/env'
import { PrismaClient } from '@prisma/client'

nextEnv.loadEnvConfig(process.cwd(), true)
const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is missing. Configure the local or deployed PostgreSQL connection.')
  process.exit(1)
}

let target
try { target = new URL(url) } catch {
  console.error('DATABASE_URL is not a valid connection URL.')
  process.exit(1)
}
const db = new PrismaClient({ datasources: { db: { url } } })
try {
  const [status] = await db.$queryRaw`
    SELECT to_regclass('"User"') IS NOT NULL AS users,
      to_regclass('"RateLimitBucket"') IS NOT NULL AS rate_limits,
      to_regclass('_prisma_migrations') IS NOT NULL AS migrations
  `
  console.log('Database connection: ready')
  if (!status.users || !status.rate_limits || !status.migrations) {
    console.error('Required schema is missing. Verify that DATABASE_URL points to the intended database, then run npm run db:deploy.')
    process.exitCode = 1
  }
} catch (error) {
  const code = typeof error === 'object' && error !== null ? error.code ?? error.errorCode : undefined
  console.error(`Database connection: unavailable${code ? ` (${code})` : ''}`)
  if (['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) {
    console.error(`Check that PostgreSQL is listening on the configured local port ${target.port || '5432'} and that the intended development database exists.`)
  } else {
    console.error('Check the database host, credentials, network access, and connection pool configuration.')
  }
  process.exitCode = 1
} finally {
  await db.$disconnect()
}
if (!process.env.NEXTAUTH_SECRET && !process.env.AUTH_SECRET) {
  console.error('Authentication secret is missing.')
  process.exitCode = 1
}
console.log(`Catalog integration: ${process.env.TMDB_ACCESS_TOKEN || process.env.TMDB_API_KEY ? 'configured' : 'missing credentials'}`)
console.log(`AI integration: ${process.env.OPENAI_API_KEY ? 'configured' : 'fallback mode'}`)
