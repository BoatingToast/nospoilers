import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

/** The signed-in member's id, or the response to send instead. */
export async function requireLumiMember(): Promise<{ userId: string } | { denied: NextResponse }> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return {
      denied: NextResponse.json(
        { code: 'LOGIN_REQUIRED', message: 'Sign in to use Lumi.' },
        { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
      ),
    }
  }
  return { userId: session.user.id }
}
