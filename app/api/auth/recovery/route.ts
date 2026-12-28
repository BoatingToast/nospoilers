import { after } from 'next/server'
import { boundedJson } from '@/lib/bounded-json'
import { consumeRateLimit } from '@/lib/rate-limit'
import { getClientIdentifier } from '@/lib/rate-limit-key'
import { issueReset, notifyReset, recoveryConfig, redeemReset } from '@/services/password-reset'

function emailTask(task: () => Promise<void>) {
  after(async () => {
    try {
      await task()
    } catch {
      console.error('[recovery] Email task failed')
    }
  })
}

export async function POST(request: Request) {
  const config = recoveryConfig()
  if (!config) return new Response(null, { status: 503 })
  if (!request.headers.get('content-type')?.startsWith('application/json')) return new Response(null, { status: 415 })
  const body = await boundedJson(request, 2048).catch(() => null)
  const windowMs = 15 * 60_000
  const network = await consumeRateLimit({
    scope: 'recovery-network', identifier: getClientIdentifier(request), limit: 30, windowMs,
  })
  if (!network.allowed) return new Response(null, { status: 429 })

  if (body?.action === 'request') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return new Response(null, { status: 400 })
    const budget = await consumeRateLimit({ scope: 'recovery-email', identifier: email, limit: 3, windowMs })
    if (budget.allowed) emailTask(() => issueReset(config, email))
    return new Response(null, { status: 202 })
  }

  if (body?.action !== 'reset' || typeof body.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token)
    || typeof body.password !== 'string' || body.password.length < 8 || Buffer.byteLength(body.password) > 72) {
    return new Response(null, { status: 400 })
  }
  const email = await redeemReset(body.token, body.password)
  if (!email) return new Response(null, { status: 410 })
  emailTask(() => notifyReset(config, email))
  return new Response(null, { status: 204 })
}
