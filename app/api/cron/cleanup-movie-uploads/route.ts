import { NextResponse } from 'next/server'
import { deleteCaptionAsset, muxConfigured } from '@/services/mux-captions'
import { prisma } from '@/lib/db'
import { MOVIE_UPLOAD_BUCKET } from '@/lib/movie-uploads'
import { ensureMovieUploadBucket } from '@/lib/supabase-storage'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET
  if (!expected || request.headers.get('authorization') !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const now = new Date()
  let expiredRateLimits = 0
  for (let batch = 0; batch < 10; batch++) {
    const removed = await prisma.$executeRaw`
      DELETE FROM "RateLimitBucket" WHERE key IN (
        SELECT key FROM "RateLimitBucket" WHERE "expiresAt" < ${now}
        ORDER BY "expiresAt" LIMIT 10000 FOR UPDATE SKIP LOCKED
      )
    `
    expiredRateLimits += removed
    if (removed < 10_000) break
  }
  // Claim rows before touching storage. Finalization can only transition an
  // uploading row to ready, so it cannot race a claimed deletion.
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  // A creator may leave before reviewing the draft. Keep failed deletions
  // retryable and never clear a newer job on the same upload.
  if (muxConfigured()) {
    const abandoned = await prisma.uploadedMovie.findMany({
      where: { captionJob: { not: null }, updatedAt: { lt: cutoff } },
      select: { id: true, captionJob: true }, take: 5, orderBy: { updatedAt: 'asc' },
    })
    for (const { id, captionJob } of abandoned) {
      if (!captionJob) continue
      try {
        await deleteCaptionAsset(captionJob)
        await prisma.uploadedMovie.updateMany({ where: { id, captionJob }, data: { captionJob: null } })
      } catch {
        console.error('[cleanup-movie-uploads] Caption cleanup will retry', id)
      }
    }
  }
  const retryBefore = new Date(now.getTime() - 10 * 60 * 1000)
  const staleUploads = await prisma.$queryRaw<Array<{ id: string; storagePath: string }>>`
    UPDATE "UploadedMovie" SET status = 'deleting', "updatedAt" = ${now}
    WHERE id IN (
      SELECT id FROM "UploadedMovie"
      WHERE (status = 'uploading' AND "createdAt" < ${cutoff})
         OR (status = 'deleting' AND "updatedAt" < ${retryBefore})
      ORDER BY "createdAt" LIMIT 100 FOR UPDATE SKIP LOCKED
    ) RETURNING id, "storagePath"
  `

  if (staleUploads.length === 0) {
    return NextResponse.json({ removed: 0, expiredRateLimits: expiredRateLimits })
  }

  try {
    const supabase = await ensureMovieUploadBucket()
    const { error } = await supabase.storage
      .from(MOVIE_UPLOAD_BUCKET)
      .remove(staleUploads.map(upload => upload.storagePath))
    if (error) throw error

    const result = await prisma.uploadedMovie.deleteMany({
      where: { id: { in: staleUploads.map(upload => upload.id) }, status: 'deleting' },
    })
    return NextResponse.json({
      removed: result.count,
      expiredRateLimits: expiredRateLimits,
    })
  } catch (error) {
    console.error('[cron/cleanup-movie-uploads]', error)
    return NextResponse.json({ error: 'Upload cleanup failed' }, { status: 500 })
  }
}
