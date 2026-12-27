import type { Metadata } from 'next'
import Link from 'next/link'
import { Panel } from '@/components/audience/Analytics'
import OverviewTrends from '@/components/admin/OverviewTrends'
import { AdminHeader, DataTable, number, share, TitleLink } from '@/components/admin/ui'
import { requireAdminPage } from '@/lib/admin-page'
import { parseRange, type AdminSearchParams } from '@/lib/admin-range'
import { activationFunnel, overviewSeries, titleDemand } from '@/services/admin-platform'

export const metadata: Metadata = { title: 'Admin overview' }

export default async function AdminOverviewPage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdminPage()
  const range = parseRange((await searchParams).range)
  const [series, funnel, titles] = await Promise.all([overviewSeries(range), activationFunnel(range), titleDemand(range, 8)])
  const steps = [
    ['Joined', funnel.joined],
    ['Finished onboarding', funnel.onboarded],
    ['Rated, saved, or posted in week one', funnel.acted],
    ['Did so again after the first day', funnel.returned],
  ] as const
  return (
    <>
      <AdminHeader title="Platform overview." range={range}
        description="Days are in UTC and today is still in progress. Active members did something deliberate, such as rate, save, review, or post. Visits exclude people who turned analytics off." />
      <div className="space-y-6">
        <OverviewTrends series={series} />
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="First week" description={`Members who joined in the last ${range.days} days. The newest are still in their first week.`}>
            <ol className="space-y-4">
              {steps.map(([label, count]) => (
                <li key={label}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="text-ns-muted">{label}</span>
                    <span className="font-semibold tabular-nums text-ns-text">{number(count)} · {share(count, funnel.joined)}</span>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-ns-surface-2">
                    <div className="h-full rounded-full bg-ns-chart-1" style={{ width: funnel.joined ? `${(count / funnel.joined) * 100}%` : 0 }} />
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
          <Panel title="Most wanted films" action={<Link href={`/admin/titles?range=${range.value}`} className="text-sm font-semibold text-ns-secondary-readable hover:underline">All films</Link>}>
            <DataTable caption="Most wanted films" rows={titles} rowKey={row => row.tmdbId} empty="No film activity in this period." columns={[
              { label: 'Film', render: row => <TitleLink id={row.tmdbId} title={row.title} /> },
              { label: 'Views', align: 'right', render: row => number(row.views) },
              { label: 'Saves', align: 'right', render: row => number(row.saves) },
              { label: 'Ratings', align: 'right', render: row => number(row.ratings) },
            ]} />
          </Panel>
        </div>
      </div>
    </>
  )
}
