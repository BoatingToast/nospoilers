import type { Metadata } from 'next'
import { Panel } from '@/components/audience/Analytics'
import { AdminHeader, DataTable, ExportLink, decimal, number, TitleLink } from '@/components/admin/ui'
import { requireAdminPage } from '@/lib/admin-page'
import { parseRange, type AdminSearchParams } from '@/lib/admin-range'
import { titleDemand } from '@/services/admin-platform'

export const metadata: Metadata = { title: 'Film demand' }

export default async function TitlesPage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdminPage()
  const range = parseRange((await searchParams).range)
  const rows = await titleDemand(range)
  return (
    <>
      <AdminHeader title="Film demand." range={range} description="What people on NoSpoilers want to watch, ordered by how strongly each action signals interest." />
      <Panel title="Top 100 films"
        description="Demand adds page views (1), trailer plays (2), where-to-watch opens (3), saves and ratings (4), and reviews (5). It is a ranking aid, not an audience estimate."
        action={<ExportLink dataset="titles" range={range.value} />}>
        <DataTable caption="Film demand" rows={rows} rowKey={row => row.tmdbId} empty="No film activity in this period." columns={[
          { label: 'Film', render: row => <TitleLink id={row.tmdbId} title={row.title} /> },
          { label: 'Demand', align: 'right', render: row => <strong>{number(row.demand)}</strong> },
          { label: 'Views', align: 'right', render: row => number(row.views) },
          { label: 'Clicks', align: 'right', render: row => number(row.clicks) },
          { label: 'Trailers', align: 'right', render: row => number(row.trailers) },
          { label: 'Where to watch', align: 'right', render: row => number(row.providers) },
          { label: 'Saves', align: 'right', render: row => number(row.saves) },
          { label: 'Ratings', align: 'right', render: row => number(row.ratings) },
          { label: 'Avg score', align: 'right', render: row => decimal(row.averageScore, 0) },
          { label: 'Reviews', align: 'right', render: row => number(row.reviews) },
        ]} />
      </Panel>
    </>
  )
}
