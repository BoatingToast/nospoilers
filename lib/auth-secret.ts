/** NextAuth and its JWT verifier use the same environment-provided secret. */
export const AUTH_SECRET = process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET
