import type { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import bcrypt from 'bcryptjs'
import { prisma } from './db'
import { consumeRateLimit } from './rate-limit'
import { hasAdminAccess, isAdminEmail } from './admin-access'
import { AUTH_SECRET } from './auth-secret'
import { getClientIdentifier } from './rate-limit-key'

const DUMMY_PASSWORD_HASH = '$2a$12$vqL2EVCQFHw3TCDLli5rZukLEKDXupsPT9I.6PBMNQJm3YqLGqWDK'
export const authOptions: NextAuthOptions = {
  secret: AUTH_SECRET,
  providers: [
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email:    { label: 'Email',    type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        if (typeof credentials?.email !== 'string' || typeof credentials.password !== 'string') return null
        const email = credentials.email.toLowerCase().trim()
        const password = credentials.password
        if (!email || email.length > 254 || !password || password.length > 1024) return null

        try {
          const clientIdentifier = getClientIdentifier({ headers: new Headers(request.headers) })
          if (clientIdentifier !== 'ip:unknown-client') {
            const networkBudget = await consumeRateLimit({
              scope: 'auth-login-network', identifier: clientIdentifier, limit: 60, windowMs: 15 * 60 * 1000,
            })
            if (!networkBudget.allowed) return null
          }
          const budget = await consumeRateLimit({
            scope: 'auth-login', identifier: email, limit: 10, windowMs: 15 * 60 * 1000,
          })
          if (!budget.allowed) return null

          const user = await prisma.user.findUnique({
            where: { email },
            select: { id: true, email: true, username: true, password: true, avatarUrl: true, onboardingCompleted: true, isAdmin: true },
          })
          // Perform comparable password work for unknown accounts.
          const passwordMatch = await bcrypt.compare(password, user?.password ?? DUMMY_PASSWORD_HASH)
          if (!user || !passwordMatch) return null

          return {
            id: user.id, email: user.email, name: user.username, image: user.avatarUrl,
            onboardingCompleted: user.onboardingCompleted, isAdmin: hasAdminAccess(user),
          }
        } catch (error) {
          console.error('[auth-login] authentication unavailable', error instanceof Error ? error.name : 'Unknown error')
          throw new Error('AuthenticationUnavailable')
        }
      },
    }),
  ],
  session: {
    strategy: 'jwt',
    maxAge:   30 * 24 * 60 * 60,
  },
  pages: {
    signIn: '/login',
    error:  '/login',
  },
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id
        token.onboardingCompleted = user.onboardingCompleted ?? false
        token.image = user.image ?? null
        token.isAdmin = user.isAdmin === true
      } else if (trigger === 'update' || isAdminEmail(token.email)) {
        // A client session update is a request to refresh server-owned claims.
        // The current database grant is authoritative for the administrator.
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: token.id },
            select: { onboardingCompleted: true, avatarUrl: true, email: true, isAdmin: true },
          })
          token.onboardingCompleted = dbUser?.onboardingCompleted ?? false
          token.image = dbUser?.avatarUrl ?? null
          token.isAdmin = hasAdminAccess(dbUser)
        } catch (error) {
          token.isAdmin = false
          console.error('[auth-session] claim refresh unavailable', error instanceof Error ? error.name : 'Unknown error')
        }
      }
      return token
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id                  = token.id
        session.user.onboardingCompleted  = token.onboardingCompleted ?? false
        session.user.image               = token.image ?? null
        session.user.isAdmin              = token.isAdmin === true
      }
      return session
    },
  },
}
