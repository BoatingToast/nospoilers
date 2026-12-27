import type { Metadata } from 'next'
import Link from 'next/link'
import { Panel } from '@/components/audience/Analytics'
import { AdminHeader, DataTable, number, Pill, shortDate } from '@/components/admin/ui'
import { controlClass } from '@/components/settings/FormControls'
import Button from '@/components/ui/Button'
import { requireAdminPage } from '@/lib/admin-page'
import { firstParam, type AdminSearchParams } from '@/lib/admin-range'
import { boundedInteger } from '@/lib/request-limits'
import { memberList, MEMBERS_PER_PAGE } from '@/services/admin-platform'

export const metadata: Metadata = { title: 'Members' }

export default async function MembersPage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdminPage()
  const params = await searchParams
  const query = firstParam(params.q).trim().slice(0, 100)
  const page = boundedInteger(firstParam(params.page), 1, 10_000)
  const { total, rows } = await memberList(query, page)
  const pages = Math.max(1, Math.ceil(total / MEMBERS_PER_PAGE))
  const pageHref = (target: number) => `?${new URLSearchParams({ ...(query ? { q: query } : {}), page: String(target) })}`
  return (
    <>
      <AdminHeader title="Members." description="Newest accounts first. This page shows personal details, so take care when sharing your screen." />
      <form className="mb-6 flex flex-wrap items-end gap-3">
        <div className="min-w-60 flex-1">
          <label htmlFor="member-search" className="mb-2 block text-sm font-semibold text-ns-text">Find a member</label>
          <input id="member-search" name="q" type="search" defaultValue={query} placeholder="Username or email" className={controlClass} />
        </div>
        <Button type="submit">Search members</Button>
      </form>
      <Panel title={`${number(total)} ${query ? 'matching ' : ''}${total === 1 ? 'member' : 'members'}`}>
        <DataTable caption="Members" rows={rows} rowKey={row => row.id} empty="No members match this search." columns={[
          { label: 'Member', render: row => (
            <>
              <Link href={`/profile/${encodeURIComponent(row.username)}`} className="font-semibold hover:text-ns-secondary-readable">{row.username}</Link>
              {row.isAdmin && <span className="ml-2 text-ns-secondary-readable">Admin</span>}
              <span className="block text-ns-muted">{row.email}</span>
            </>
          ) },
          { label: 'Joined', render: row => <span className="whitespace-nowrap">{shortDate(row.createdAt)}</span> },
          { label: 'Last active', render: row => <span className="whitespace-nowrap">{shortDate(row.lastActiveAt)}</span> },
          { label: 'Onboarded', render: row => (row.onboardingCompleted ? 'Yes' : 'No') },
          { label: 'Ratings', align: 'right', render: row => number(row._count.movieRatings) },
          { label: 'Saved', align: 'right', render: row => number(row._count.watchlistItems) },
          { label: 'Reviews', align: 'right', render: row => number(row._count.reviews) },
          { label: 'Messages', align: 'right', render: row => number(row._count.spoilerZoneMessages) },
          { label: 'Followers', align: 'right', render: row => number(row._count.followers) },
        ]} />
        {pages > 1 && (
          <nav aria-label="Member pages" className="mt-6 flex items-center gap-3 text-sm text-ns-muted">
            {page > 1 && <Pill href={pageHref(page - 1)} active={false}>Previous</Pill>}
            Page {page} of {pages}
            {page < pages && <Pill href={pageHref(page + 1)} active={false}>Next</Pill>}
          </nav>
        )}
      </Panel>
    </>
  )
}
