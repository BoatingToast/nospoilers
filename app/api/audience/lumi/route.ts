import { audienceApiError, audienceJson, audienceUser } from '@/lib/audience-api'
import { audiencePulse } from '@/services/lumi-research'

export async function GET() {
  try {
    await audienceUser()
    return audienceJson(await audiencePulse())
  } catch (error) {
    return audienceApiError(error)
  }
}
