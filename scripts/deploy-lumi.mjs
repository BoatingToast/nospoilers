import { execFileSync } from 'node:child_process'
import { PrismaClient } from '@prisma/client'
import { readdirSync } from 'node:fs'

const releases = ['20270101120000_lumi_memory', '20270102120000_lumi_radar']

// Git deployments bypass the optional Actions release job. Keep previews,
// local builds and non-main branches away from the production database.
if (process.env.VERCEL_ENV === 'production' && process.env.VERCEL_GIT_COMMIT_REF === 'main') {
  const datasourceUrl = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL
  if (!datasourceUrl) throw new Error('Missing production database connection')
  const db = new PrismaClient({ datasourceUrl })
  try {
    const applied = await db.$queryRaw`
      SELECT migration_name FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
    `
    const done = new Set(applied.map(row => row.migration_name))
    if (releases.some(name => !done.has(name))) {
      const pending = readdirSync('prisma/migrations', { withFileTypes: true })
        .filter(entry => entry.isDirectory() && !done.has(entry.name))
      if (pending.some(entry => !releases.includes(entry.name))) {
        throw new Error('Unexpected pending migrations. Review production migration history before releasing Lumi.')
      }
      execFileSync('npm', ['run', 'db:deploy'], {
        env: { ...process.env, DATABASE_URL: datasourceUrl }, stdio: 'inherit',
      })
    }
  } finally {
    await db.$disconnect()
  }
}
