import { theaterApiError, theaterJson, theaterUser } from '@/lib/theater-api'
import { muxConfigured } from '@/services/mux-captions'
import { signedTheaterUpload } from '@/services/theater'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await theaterUser()
    return theaterJson({ ...await signedTheaterUpload((await params).id, user.id), automatic: muxConfigured() })
  } catch (error) { return theaterApiError(error) }
}
