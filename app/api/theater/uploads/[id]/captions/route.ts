import { theaterApiError, theaterJson, theaterUser } from '@/lib/theater-api'
import { enforceRateLimit } from '@/lib/rate-limit'
import { TheaterError } from '@/lib/theater'
import { parseCaptions } from '@/lib/caption-track'
import { prisma } from '@/lib/db'
import { signedTheaterUpload } from '@/services/theater'
import { startCaptions, captionDraft, deleteCaptionAsset } from '@/services/mux-captions'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await theaterUser()
    const { id } = await params
    if (!req.headers.get('content-type')?.includes('application/json')) throw new TheaterError('Expected JSON.')
    const raw = await req.text()
    if (raw.length > 1100000) throw new TheaterError('Track too large.', 413)
    const body = JSON.parse(raw)
    const generate = body?.action === 'generate'
    const limited = await enforceRateLimit(req, {
      scope: generate ? 'mux-create' : 'caption-edit', identifier: user.id,
      limit: generate ? 3 : 30, windowMs: generate ? 86400000 : 60000,
    })
    if (limited) return limited
    const where = { id, userId: user.id, status: 'ready' }
    const film = await prisma.uploadedMovie.findFirst({
      where, select: { captionJob: true, updatedAt: true },
    })
    if (!film) throw new TheaterError('Upload not found.', 404)
    const job = film.captionJob
    const conflict = new TheaterError('Captions changed. Reload this upload to continue.', 409)
    if (generate) {
      if (job) throw conflict
      const { url } = await signedTheaterUpload(id, user.id)
      const asset = await startCaptions(url)
      try {
        const saved = await prisma.uploadedMovie.updateMany({
          where: { ...where, captionJob: null, updatedAt: film.updatedAt }, data: { captionJob: asset },
        })
        if (!saved.count) throw conflict
      } catch (error) {
        await deleteCaptionAsset(asset)
        throw error
      }
      return theaterJson({ pending: true })
    }
    if (body?.action === 'check' && job) {
      const draft = await captionDraft(job)
      return theaterJson({ pending: true, draft })
    }
    if (body?.action !== 'save' && body?.action !== 'cancel') throw new TheaterError('Choose a caption action.')
    const saving = body.action === 'save'
    if (saving) {
      if (typeof body.text !== 'string') throw new TheaterError('Provide WebVTT captions.')
      if (body.text) {
        try { parseCaptions(body.text) } catch (error) {
          throw new TheaterError(error instanceof Error ? error.message : 'Check the captions.')
        }
      }
    }
    if (!saving && !job) throw conflict
    if (job) await deleteCaptionAsset(job)
    const saved = await prisma.uploadedMovie.updateMany({
      where: { ...where, captionJob: job, updatedAt: film.updatedAt },
      data: { captionJob: null, ...(saving ? { captions: body.text || null } : {}) },
    })
    if (!saved.count) throw conflict
    return theaterJson({ pending: false })
  } catch (error) { return theaterApiError(error) }
}
