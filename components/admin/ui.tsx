import Link from 'next/link'
import { ADMIN_RANGES, percentChange, type AdminRange } from '@/lib/admin-range'
import { cn } from '@/lib/utils'

export const number = (value: number | bigint | null | undefined) => (value == null ? '—' : value.toLocaleString('en-US'))
export const decimal = (value: number | null | undefined, digits = 1) => (value == null ? '—' : value.toFixed(digits))
export const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—')
export const compactMoney = (value: bigint | null) => (value == null ? '—'
  : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(value))
export const shortDate = (value: Date | null) => (value
  ? value.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—')

/** Title, reporting period, and one sentence on what the figures mean. */
export function AdminHeader({ title, description, range, params = {} }: {
  title: string
  description: string
  range?: AdminRange
  params?: Record<string, string>
}) {
  return (
    <header className="mb-7">
      <h1 className="font-display text-4xl text-ns-text">{title}</h1>
      <p className="mt-3 max-w-2xl text-base leading-relaxed text-ns-muted">{description}</p>
      {range && (
        <nav aria-label="Reporting period" className="mt-5 flex flex-wrap gap-2">
          {ADMIN_RANGES.map(option => (
            <Pill key={option.value} href={`?${new URLSearchParams({ ...params, range: option.value })}`} active={option.value === range.value}>
              {option.label}
            </Pill>
          ))}
        </nav>
      )}
    </header>
  )
}

export function Pill({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? 'true' : undefined}
      className={cn('flex min-h-10 items-center rounded-full px-4 text-sm font-semibold transition-colors',
        active ? 'bg-ns-text text-ns-bg' : 'bg-ns-surface text-ns-muted hover:bg-ns-surface-2')}
    >
      {children}
    </Link>
  )
}

export function Change({ current, previous }: { current: number; previous: number }) {
  const change = percentChange(current, previous)
  if (change === null) return <span className="text-ns-muted">No earlier period to compare</span>
  const tone = change > 0 ? 'text-ns-success' : change < 0 ? 'text-ns-danger' : 'text-ns-muted'
  return (
    <span className="text-ns-muted">
      <span className={cn('font-semibold', tone)}>{change > 0 ? '↑ ' : change < 0 ? '↓ ' : ''}{Math.abs(change).toFixed(0)}%</span> vs previous period
    </span>
  )
}

export interface Column<Row> {
  label: string
  render: (row: Row) => React.ReactNode
  align?: 'right'
}

export function DataTable<Row>({ rows, columns, rowKey, caption, empty }: {
  rows: Row[]
  columns: Column<Row>[]
  rowKey: (row: Row) => string | number
  caption: string
  empty: string
}) {
  if (!rows.length) return <p className="text-base text-ns-muted">{empty}</p>
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-ns-muted">
          <tr>
            {columns.map(column => (
              <th key={column.label} scope="col" className={cn('whitespace-nowrap px-3 py-3 font-semibold first:pl-0 last:pr-0', column.align && 'text-right')}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ns-border text-ns-text">
          {rows.map(row => (
            <tr key={rowKey(row)}>
              {columns.map(column => (
                <td key={column.label} className={cn('px-3 py-3 first:pl-0 last:pr-0', column.align && 'text-right tabular-nums')}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function TitleLink({ id, title }: { id: number; title: string }) {
  return <Link href={`/movie/${id}`} prefetch={false} className="font-semibold text-ns-text hover:text-ns-secondary-readable">{title}</Link>
}

/** A plain anchor: Next's Link would prefetch, and so run, the export. */
export function ExportLink({ dataset, range, label = 'Export CSV' }: { dataset: string; range: string; label?: string }) {
  return (
    <a href={`/api/admin/export?dataset=${dataset}&range=${range}`} download
      className="inline-flex min-h-10 items-center rounded-full border border-ns-border-strong px-4 text-sm font-semibold text-ns-text transition-colors hover:bg-ns-surface-2">
      {label}
    </a>
  )
}
