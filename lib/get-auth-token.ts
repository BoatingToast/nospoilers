import type { NextRequest } from 'next/server'
import { prisma } from './db'
import { readSessionToken } from './session-cookie'

export async function getToken(options: { req: NextRequest }) {
  const token = await readSessionToken(options)
  if (!token?.id) return null
  const user = await prisma.user.findUnique({
    where: { id: token.id }, select: { sessionVersion: true },
  })
  return user && user.sessionVersion === (token.sessionVersion ?? 0) ? token : null
}
