'use client'

import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Change } from './ui'
import { cn } from '@/lib/utils'
import type { OverviewSeries } from '@/services/admin-platform'

const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`)
  .toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** Metric cards that choose which trend is charted below them. */
export default function OverviewTrends({ series }: { series: OverviewSeries }) {
  const [selectedKey, setSelectedKey] = useState(series[0].key)
  const selected = series.find(item => item.key === selectedKey) ?? series[0]
  return (
    <div className="space-y-6">
      <div role="group" aria-label="Metric to chart" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {series.map(item => (
          <button
            key={item.key}
            type="button"
            aria-pressed={item.key === selected.key}
            onClick={() => setSelectedKey(item.key)}
            className={cn('min-w-0 rounded-2xl p-5 text-left transition-colors',
              item.key === selected.key ? 'bg-ns-tile-lilac' : 'bg-ns-surface hover:bg-ns-surface-2')}
          >
            <span className="block text-sm font-semibold text-ns-muted">{item.label}</span>
            <span className="mt-2 block font-display text-3xl tabular-nums text-ns-text">{item.total.toLocaleString('en-US')}</span>
            <span className="mt-2 block text-sm"><Change current={item.total} previous={item.previousTotal} /></span>
          </button>
        ))}
      </div>
      <section className="rounded-2xl bg-ns-surface p-5 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-heading text-xl font-bold text-ns-text">{selected.label} per day</h2>
          <p className="flex gap-5 text-sm text-ns-muted">
            <span className="flex items-center gap-2"><span aria-hidden="true" className="h-0.5 w-5 bg-ns-chart-1" />This period</span>
            <span className="flex items-center gap-2"><span aria-hidden="true" className="w-5 border-t-2 border-dashed border-ns-chart-6" />Previous period</span>
          </p>
        </div>
        <div className="mt-6 h-64" role="img" aria-label={`${selected.label} per day. Total ${selected.total}, previous period ${selected.previousTotal}. Daily values are in the table below.`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={selected.points} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
              <CartesianGrid vertical={false} stroke="rgb(var(--ns-border))" />
              <XAxis dataKey="day" tickFormatter={dayLabel} minTickGap={48} tickLine={false} axisLine={false} tick={{ fill: 'rgb(var(--ns-muted))', fontSize: 12 }} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: 'rgb(var(--ns-muted))', fontSize: 12 }} />
              <Tooltip
                cursor={{ stroke: 'rgb(var(--ns-border-strong))' }}
                content={({ active, payload }) => {
                  const point = payload?.[0]?.payload as OverviewSeries[number]['points'][number] | undefined
                  return active && point ? (
                    <div className="rounded-xl bg-ns-surface-3 px-4 py-3 text-sm shadow-xl">
                      <p className="text-ns-muted">{dayLabel(point.day)}</p>
                      <p className="mt-1 font-semibold tabular-nums text-ns-text">{point.value.toLocaleString('en-US')}</p>
                      <p className="tabular-nums text-ns-muted">{point.previous.toLocaleString('en-US')} previous period</p>
                    </div>
                  ) : null
                }}
              />
              <Line type="linear" dataKey="previous" stroke="rgb(var(--ns-chart-6))" strokeWidth={2} strokeDasharray="4 5" dot={false} activeDot={false} isAnimationActive={false} />
              <Line type="linear" dataKey="value" stroke="rgb(var(--ns-chart-1))" strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: 'rgb(var(--ns-surface))', strokeWidth: 2 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-ns-secondary-readable">Show daily values</summary>
          <div className="mt-3 max-h-72 overflow-auto">
            <table className="w-full text-left text-sm tabular-nums">
              <thead className="text-ns-muted"><tr><th scope="col" className="py-2">Day</th><th scope="col" className="py-2 text-right">This period</th><th scope="col" className="py-2 text-right">Previous</th></tr></thead>
              <tbody className="divide-y divide-ns-border text-ns-text">
                {[...selected.points].reverse().map(point => (
                  <tr key={point.day}><td className="py-2">{dayLabel(point.day)}</td><td className="py-2 text-right">{point.value}</td><td className="py-2 text-right">{point.previous}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </div>
  )
}
