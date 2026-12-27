import type { Metadata } from 'next'
import { Distribution, Panel, Stat } from '@/components/audience/Analytics'
import { AdminHeader, DataTable, ExportLink, number, share } from '@/components/admin/ui'
import { requireAdminPage } from '@/lib/admin-page'
import { USAGE_RETENTION_DAYS } from '@/lib/usage-events'
import { dataInventory, EXPORTS } from '@/services/admin-platform'
import { CATALOG_RETENTION_DAYS } from '@/services/entertainment-data'

export const metadata: Metadata = { title: 'Collection' }

const STATUS: Record<string, { label: string; tone: string }> = {
  completed: { label: 'Completed', tone: 'text-ns-success' },
  partial: { label: 'Some requests failed', tone: 'text-ns-warning' },
  failed: { label: 'Failed', tone: 'text-ns-danger' },
  running: { label: 'Did not finish', tone: 'text-ns-warning' },
}
const timestamp = (value: Date) => `${value.toISOString().slice(0, 16).replace('T', ' ')} UTC`

export default async function DataPage() {
  await requireAdminPage()
  const data = await dataInventory()
  // A run is limited to one minute, so a recent one may still be working.
  const recently = new Date().getTime() - 2 * 60_000
  return (
    <>
      <AdminHeader title="Collection." description={`What NoSpoilers records, whether the daily job is healthy, and exports. Usage events are kept for ${USAGE_RETENTION_DAYS} days and market history for ${CATALOG_RETENTION_DAYS}.`} />
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          {data.catalog.map(row => (
            <Stat key={row.mediaType} label={row.mediaType === 'tv' ? 'Series tracked' : 'Films tracked'} value={number(row.titles)} detail={`${share(row.detailed, row.titles)} with full details`} />
          ))}
          <Stat label="Members with analytics off" value={number(data.optOuts)} />
        </div>
        <Panel title="Daily entertainment collection" description="Runs at 06:00 UTC. Full details fill in over several days, most popular titles first.">
          <DataTable caption="Collection runs" rows={data.runs} rowKey={row => row.id} empty="The job has not run yet." columns={[
            { label: 'Started', render: row => <span className="whitespace-nowrap tabular-nums">{timestamp(row.startedAt)}</span> },
            { label: 'Result', render: row => {
              const status = row.status === 'running' && row.startedAt.getTime() > recently
                ? { label: 'Running', tone: 'text-ns-muted' } : STATUS[row.status] ?? STATUS.failed
              return <><span className={`font-semibold ${status.tone}`}>{status.label}</span>{row.message && <span className="block text-ns-muted">{row.message}</span>}</>
            } },
            { label: 'Titles observed', align: 'right', render: row => number(row.titles) },
            { label: 'Details refreshed', align: 'right', render: row => number(row.details) },
            { label: 'Failed requests', align: 'right', render: row => number(row.errors) },
          ]} />
        </Panel>
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Usage events">
            <DataTable caption="Usage events" rows={data.events} rowKey={row => row.name} empty="No usage events recorded yet." columns={[
              { label: 'Event', render: row => row.name.replaceAll('_', ' ') },
              { label: 'Stored', align: 'right', render: row => number(row.count) },
              { label: 'Latest', align: 'right', render: row => <span className="whitespace-nowrap">{timestamp(row.last)}</span> },
            ]} />
          </Panel>
          <Panel title="Stored records"><Distribution rows={data.records} /></Panel>
        </div>
        <Panel title="Exports" description="The last 180 days, up to 50,000 rows each. Exports contain no member names, emails, or IDs, and each one is logged.">
          <div className="flex flex-wrap gap-3">
            {Object.entries(EXPORTS).map(([dataset, label]) => <ExportLink key={dataset} dataset={dataset} range="180d" label={label} />)}
          </div>
          {data.audit.length > 0 && (
            <ul className="mt-6 divide-y divide-ns-border text-sm">
              {data.audit.map(row => (
                <li key={row.id} className="flex justify-between gap-3 py-2.5">
                  <span className="text-ns-text">{EXPORTS[row.targetId as keyof typeof EXPORTS] ?? row.targetId}</span>
                  <time className="text-ns-muted">{timestamp(row.createdAt)}</time>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  )
}
