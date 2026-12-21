import { Prisma } from '@prisma/client'
import { NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/db'
import { enforceRateLimit } from '@/lib/rate-limit'
import { isAdminEmail } from '@/lib/admin-access'

export async function POST(req: Request) {
  const limited = await enforceRateLimit(req, {
    scope: 'auth-register', limit: 5, windowMs: 60 * 60 * 1000,
  })
  if (limited) return limited

  try {
    const body = await req.json().catch(() => null)
    const normalizedEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const username = typeof body?.username === 'string' ? body.username.trim() : ''
    const password = typeof body?.password === 'string' ? body.password : ''

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
    }
    if (username.length < 3 || username.length > 64) {
      return NextResponse.json({ error: 'Username must be 3–64 characters.' }, { status: 400 })
    }
    if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
      return NextResponse.json({ error: 'Password must be at least 8 characters and no more than 72 bytes.' }, { status: 400 })
    }

    // The administrator is provisioned explicitly; public registration cannot
    // claim this address and acquire a future administrative grant.
    if (isAdminEmail(normalizedEmail)) {
      return NextResponse.json({ error: 'This account is reserved. Sign in with your existing account.' }, { status: 403 })
    }

    const existing = await prisma.user.findFirst({
      select: { email: true },
      where: {
        OR: [
          { email: normalizedEmail },
          { username },
        ],
      },
    })

    if (existing) {
      const field = existing.email === normalizedEmail ? 'Email' : 'Username'
      return NextResponse.json({ error: `${field} is already taken.` }, { status: 409 })
    }

    const hashed = await bcrypt.hash(password, 12)

    const user = await prisma.user.create({
      data: {
        email:    normalizedEmail,
        password: hashed,
        username,
      },
      select: { id: true, email: true, username: true, createdAt: true },
    })

    return NextResponse.json({ user }, { status: 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'Email or username is already taken.' }, { status: 409 })
    }
    console.error('[auth-register]', error instanceof Error ? error.name : 'Unknown error')
    return NextResponse.json({ error: 'Registration is temporarily unavailable. Please try again.' }, { status: 503 })
  }
}
