import type { Metadata } from 'next'
import { Distribution, Panel, Stat } from '@/components/audience/Analytics'
import { AdminHeader, DataTable, decimal, number, share } from '@/components/admin/ui'
import { requireAdminPage } from '@/lib/admin-page'
import { parseRange, type AdminSearchParams } from '@/lib/admin-range'
import { behaviorReport } from '@/services/admin-platform'

export const metadata: Metadata = { title: 'Behavior' }

// Google's published "good" thresholds, at the 75th percentile.
const VITALS: Record<string, { label: string; good: number; unit: string }> = {
  LCP: { label: 'Largest content shown', good: 2500, unit: 'ms' },
  INP: { label: 'Response to input', good: 200, unit: 'ms' },
  CLS: { label: 'Layout shift', good: 0.1, unit: '' },
  FCP: { label: 'First content shown', good: 1800, unit: 'ms' },
  TTFB: { label: 'Server response', good: 800, unit: 'ms' },
}

export default async function BehaviorPage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdminPage()
  const range = parseRange((await searchParams).range)
  const report = await behaviorReport(range)
  const { visits } = report
  const none = 'Nothing recorded in this period.'
  return (
    <>
      <AdminHeader title="Behavior." range={range} description="How people move through NoSpoilers. A visit ends after 30 idle minutes or a full page reload, so visits count sessions and not people." />
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Visits" value={number(visits.visits)} />
          <Stat label="Pages per visit" value={decimal(visits.pages)} />
          <Stat label="One-page visits" value={share(visits.single, visits.visits)} />
          <Stat label="Signed-in visits" value={share(visits.signedIn, visits.visits)} />
        </div>
        <Panel title="Pages" description="Reading time is the median time the tab was visible.">
          <DataTable caption="Pages" rows={report.routes} rowKey={row => row.route} empty={none} columns={[
            { label: 'Page', render: row => row.route },
            { label: 'Views', align: 'right', render: row => number(row.views) },
            { label: 'Visits', align: 'right', render: row => number(row.visits) },
            { label: 'Reading time', align: 'right', render: row => (row.seconds == null ? '—' : `${Math.round(row.seconds)}s`) },
            { label: 'Avg scroll', align: 'right', render: row => (row.scroll == null ? '—' : `${Math.round(row.scroll)}%`) },
          ]} />
        </Panel>
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          <Panel title="Referring sites"><Distribution verbatim rows={report.referrers} empty={none} /></Panel>
          <Panel title="Campaigns" description="From utm_source and utm_campaign links."><Distribution verbatim rows={report.campaigns} empty={none} /></Panel>
          <Panel title="Countries"><Distribution rows={report.countries} empty={none} /></Panel>
          <Panel title="Devices"><Distribution rows={report.devices} empty={none} /></Panel>
          <Panel title="Browsers"><Distribution rows={report.browsers} empty={none} /></Panel>
          <Panel title="Streaming services opened"><Distribution rows={report.providers} empty={none} /></Panel>
        </div>
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Speed" description="Three in four page loads were at least this fast.">
            <DataTable caption="Speed" rows={report.vitals.filter(row => VITALS[row.metric])} rowKey={row => row.metric} empty={none} columns={[
              { label: 'Measure', render: row => VITALS[row.metric].label },
              { label: 'Result', align: 'right', render: row => `${row.metric === 'CLS' ? row.p75.toFixed(2) : Math.round(row.p75)}${VITALS[row.metric].unit}` },
              { label: 'Rating', render: row => (row.p75 <= VITALS[row.metric].good
                ? <span className="font-semibold text-ns-success">Good</span>
                : <span className="font-semibold text-ns-warning">Needs work</span>) },
              { label: 'Samples', align: 'right', render: row => number(row.samples) },
            ]} />
          </Panel>
          <Panel title="Browser errors">
            <DataTable caption="Browser errors" rows={report.errors} rowKey={row => `${row.route}:${row.error}`} empty="No browser errors in this period." columns={[
              { label: 'Page', render: row => row.route },
              { label: 'Error', render: row => row.error },
              { label: 'Count', align: 'right', render: row => number(row.count) },
            ]} />
          </Panel>
          <Panel title="Other sites opened"><Distribution verbatim rows={report.outbound} empty={none} /></Panel>
        </div>
      </div>
    </>
  )
}
