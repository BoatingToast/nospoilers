import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/db'

const digest = (token: string) => createHash('sha256').update(token).digest('hex')

export function recoveryConfig() {
  const { NEXTAUTH_URL, RESEND_API_KEY, RESEND_FROM } = process.env
  if (!NEXTAUTH_URL || !RESEND_API_KEY || !RESEND_FROM) return null
  let url: URL
  try {
    url = new URL(NEXTAUTH_URL)
  } catch {
    return null
  }
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !local) return null
  return { origin: url.origin, apiKey: RESEND_API_KEY, from: RESEND_FROM }
}

type Config = NonNullable<ReturnType<typeof recoveryConfig>>

async function send(config: Config, email: string, subject: string, text: string) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: config.from, to: [email], subject, text }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Email delivery failed')
}

export async function issueReset(config: Config, email: string) {
  const token = randomBytes(32).toString('hex')
  const resetDigest = digest(token)
  const result = await prisma.user.updateMany({
    where: { email },
    data: { resetDigest, resetExpiresAt: new Date(Date.now() + 30 * 60_000) },
  })
  if (!result.count) return
  // A fragment keeps the secret out of HTTP access logs and referrer headers.
  const link = config.origin + '/reset-password#' + token
  await send(config, email, 'Reset your NoSpoilers password',
    'Choose a new password within 30 minutes:\n\n' + link + '\n\nIf you did not request this, ignore this email.')
}

export async function redeemReset(token: string, password: string) {
  const resetDigest = digest(token)
  const user = await prisma.user.findFirst({
    where: { resetDigest, resetExpiresAt: { gt: new Date() } },
    select: { id: true, email: true },
  })
  if (!user) return null
  const hash = await bcrypt.hash(password, 12)
  // Compare again after hashing. Only one concurrent submission can win.
  const result = await prisma.user.updateMany({
    where: { id: user.id, email: user.email, resetDigest, resetExpiresAt: { gt: new Date() } },
    data: { password: hash, sessionVersion: { increment: 1 }, resetDigest: null, resetExpiresAt: null },
  })
  return result.count ? user.email : null
}

export async function notifyReset(config: Config, email: string) {
  await send(config, email, 'Your NoSpoilers password changed',
    'Your password was changed and existing sessions were signed out. If this was unexpected, reset your password immediately at ' + config.origin + '/forgot-password')
}
