import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getWhereWasISession } from '@/services/where-was-i'
import Button from '@/components/ui/Button'
import WhereWasIClient from '@/components/where-was-i/WhereWasIClient'

export const metadata: Metadata = {
  title: 'Where Was I?',
  description: 'Resume a story with a source-backed refresher that stops at your confirmed progress.',
}

export default async function WhereWasIPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/login')

  const data = await getWhereWasISession(session.user.id, 'the-signal-at-kestrel')
  if (!data) {
    // Developers: run `npm run ingest:where-was-i` to load the demo story.
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center justify-center px-4 py-20 text-center sm:px-6">
        <h1 className="font-display text-4xl text-ns-text sm:text-5xl">Where was I?</h1>
        <p className="mt-4 max-w-xl text-base leading-relaxed text-ns-muted">
          Story refreshers are not available yet. Your Plot Passport still keeps your place in every film.
        </p>
        <Button href="/plot-passport" className="mt-6">Open Plot Passport</Button>
      </div>
    )
  }

  return <WhereWasIClient initialData={data} />
}
