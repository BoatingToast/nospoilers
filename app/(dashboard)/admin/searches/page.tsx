import type { Metadata } from 'next'
import { Panel, Stat } from '@/components/audience/Analytics'
import { AdminHeader, DataTable, ExportLink, number, share, type Column } from '@/components/admin/ui'
import { requireAdminPage } from '@/lib/admin-page'
import { parseRange, type AdminSearchParams } from '@/lib/admin-range'
import { searchReport } from '@/services/admin-platform'

export const metadata: Metadata = { title: 'Searches' }

export default async function SearchesPage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdminPage()
  const range = parseRange((await searchParams).range)
  const { top, empty, totals } = await searchReport(range)
  const columns: Column<(typeof top)[number]>[] = [
    { label: 'Search', render: row => row.query },
    { label: 'Visits', align: 'right', render: row => number(row.visits) },
    { label: 'Searches', align: 'right', render: row => number(row.searches) },
    { label: 'Results', align: 'right', render: row => number(row.results) },
  ]
  return (
    <>
      <AdminHeader title="Searches." range={range} description="What people look for and whether they find it. Searches that look like an email address, link, or phone number are never stored." />
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Searches" value={number(totals.searches)} />
          <Stat label="Found nothing" value={share(totals.empty, totals.searches)} />
          <Stat label="Visits that opened a film after searching" value={share(totals.clicked, totals.visits)} />
        </div>
        <Panel title="Found nothing" description="Demand the catalog or the search box is missing.">
          <DataTable caption="Searches without results" rows={empty} rowKey={row => row.query} empty="Every search found something in this period." columns={columns} />
        </Panel>
        <Panel title="Top searches" action={<ExportLink dataset="searches" range={range.value} />}>
          <DataTable caption="Top searches" rows={top} rowKey={row => row.query} empty="No searches in this period." columns={columns} />
        </Panel>
      </div>
    </>
  )
}
