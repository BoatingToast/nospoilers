import { collectEntertainmentData } from '@/services/entertainment-data'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET
  if (!expected || request.headers.get('authorization') !== `Bearer ${expected}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const result = await collectEntertainmentData()
    return Response.json(result, { status: result.status === 'failed' ? 502 : 200 })
  } catch (error) {
    console.error('[cron/collect-entertainment]', error instanceof Error ? error.name : 'Unknown error')
    return Response.json({ error: 'Collection failed.' }, { status: 500 })
  }
}
