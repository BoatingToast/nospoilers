import { notFound, redirect } from 'next/navigation'
import { audienceUser } from '@/lib/audience-api'
import { AudienceError } from '@/lib/audience-engine'

/**
 * Re-check the administrator on every page render. Layouts are not re-run on
 * client navigation, so the layout check alone would not be enough.
 */
export async function requireAdminPage() {
  try {
    return await audienceUser(true)
  } catch (error) {
    if (error instanceof AudienceError && error.status === 401) redirect('/login?callbackUrl=/admin')
    if (error instanceof AudienceError && error.status === 403) notFound()
    throw error
  }
}
