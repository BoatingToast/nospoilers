'use client'

import { Panel, useAudienceData } from './Analytics'

type Trend = { label: string; share: number | null; audience: number }

export default function LumiTrends() {
  const { data, loading, error, reload } = useAudienceData<{
    audience: number | null
    groups: { name: string; rows: Trend[] }[]
  }>('/api/audience/lumi')

  return <Panel title="What viewers ask Lumi for"
    description="Last 90 days · Opt-in viewers · Each viewer counts once per signal. Counts round down to tens. Shares round to 5 percentage points.">
    {loading ? <p role="status">Loading audience trends…</p>
      : error ? <button className="underline" onClick={reload}>Retry trend report</button>
        : !data?.groups.length ? <p className="text-sm text-ns-muted">Trends appear when at least 20 viewers share a signal.</p>
          : <>
            <p className="mb-5 text-sm text-ns-muted">{data.audience}+ contributors. Shares use all contributors. One viewer can request several genres. These reflect intent, not ticket sales.</p>
            <div className="grid gap-6 md:grid-cols-2">
              {data.groups.map(group => <section key={group.name} className="space-y-3">
                <h3 className="font-semibold">{group.name}</h3>
                {group.rows.map(row => <div key={row.label} className="space-y-1">
                  <div className="flex justify-between gap-3 text-sm">
                    <span>{row.label}</span>
                    <span className="shrink-0 tabular-nums">{row.audience}+ viewers {row.share !== null && ' · ~' + row.share + '%'}</span>
                  </div>
                  {row.share !== null && <div className="h-1.5 overflow-hidden rounded-full bg-ns-surface-2">
                    <div className="h-full bg-ns-secondary" style={{ width: row.share + '%' }} />
                  </div>}
                </div>)}
              </section>)}
            </div>
          </>}
  </Panel>
}
