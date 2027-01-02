import { checkRadars } from '@/services/lumi-radar'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== 'Bearer ' + secret) {
    return new Response(null, { status: 401 })
  }
  const result = await checkRadars()
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
}
