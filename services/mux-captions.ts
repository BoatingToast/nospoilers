import { createSign } from 'node:crypto'
import { TheaterError } from '@/lib/theater'
import { parseCaptions } from '@/lib/caption-track'

export function muxConfigured() {
  return Boolean(process.env.MUX_TOKEN_ID && process.env.MUX_TOKEN_SECRET &&
    process.env.MUX_SIGNING_KEY_ID && process.env.MUX_SIGNING_PRIVATE_KEY)
}

async function assetRequest(path: string, method: 'GET' | 'POST' | 'DELETE', body?: object) {
  if (!muxConfigured()) throw new TheaterError('Automatic captions are unavailable.', 503)
  const credentials = Buffer.from(process.env.MUX_TOKEN_ID + ':' + process.env.MUX_TOKEN_SECRET).toString('base64')
  const response = await fetch('https://api.mux.com/video/v1/assets' + path, {
    method, cache: 'no-store', signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Basic ' + credentials, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (method === 'DELETE' && (response.ok || response.status === 404)) return
  if (!response.ok) throw new TheaterError('Mux could not process this request. Try again.', 502)
  return (await response.json()).data
}

export async function startCaptions(url: string) {
  const asset = await assetRequest('', 'POST', {
    inputs: [{ url, generated_subtitles: [{ language_code: 'en', name: 'English' }] }],
    playback_policies: ['signed'],
    video_quality: 'basic',
  })
  return asset.id as string
}

export function deleteCaptionAsset(id: string) {
  return assetRequest('/' + encodeURIComponent(id), 'DELETE')
}

export async function captionDraft(id: string): Promise<string | null> {
  const asset = await assetRequest('/' + encodeURIComponent(id), 'GET')
  const track = asset.tracks?.find((t: { type: string }) => t.type === 'text')
  if (asset.status === 'errored' || track?.status === 'errored' ||
      (asset.status === 'ready' && !asset.tracks?.some((t: { type: string }) => t.type === 'audio')))
    throw new TheaterError('No captions could be generated. Cancel and use a manual track.', 422)
  if (track?.status !== 'ready') return null
  const sub = asset.playback_ids.find((p: { policy: string }) => p.policy === 'signed')?.id
  if (!sub) throw new TheaterError('Private playback ID missing.', 502)
  const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: process.env.MUX_SIGNING_KEY_ID })
  const claims = encode({ sub, aud: 'v', exp: Math.floor(Date.now() / 1000) + 120 })
  const payload = header + '.' + claims
  const key = Buffer.from(process.env.MUX_SIGNING_PRIVATE_KEY!, 'base64')
  const signature = createSign('RSA-SHA256').update(payload).sign(key, 'base64url')
  const response = await fetch(`https://stream.mux.com/${sub}/text/${track.id}.vtt?token=${payload}.${signature}`, {
    cache: 'no-store', signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw new TheaterError('Could not read the private caption track.', 502)
  const vtt = await response.text()
  try { parseCaptions(vtt) } catch { throw new TheaterError('This track requires manual correction.', 422) }
  return vtt
}
