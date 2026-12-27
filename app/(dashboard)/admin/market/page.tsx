import type { Metadata } from 'next'
import { Distribution, Panel } from '@/components/audience/Analytics'
import { AdminHeader, compactMoney, DataTable, decimal, ExportLink, number, Pill, shortDate, TitleLink } from '@/components/admin/ui'
import EmptyState from '@/components/ui/EmptyState'
import { requireAdminPage } from '@/lib/admin-page'
import { firstParam, parseRange, type AdminSearchParams } from '@/lib/admin-range'
import { marketReport } from '@/services/admin-platform'

export const metadata: Metadata = { title: 'Market' }

export default async function MarketPage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdminPage()
  const params = await searchParams
  const range = parseRange(params.range)
  const media = firstParam(params.media) === 'tv' ? 'tv' : 'movie'
  const report = await marketReport(media, range)
  const name = (row: { tmdbId: number; title: string }) => (media === 'movie'
    ? <TitleLink id={row.tmdbId} title={row.title} /> : <span className="font-semibold">{row.title}</span>)
  return (
    <>
      <AdminHeader title="Market." range={range} params={{ media }} description="Film and television popularity worldwide, observed once a day. The period sets how far back risers are compared." />
      <div className="mb-6 flex gap-2">
        <Pill href={`?media=movie&range=${range.value}`} active={media === 'movie'}>Films</Pill>
        <Pill href={`?media=tv&range=${range.value}`} active={media === 'tv'}>Series</Pill>
      </div>
      {!report ? (
        <EmptyState title="No market data collected yet" description="The daily collection job fills this page. Check its status under Collection." />
      ) : (
        <div className="space-y-6">
          <p className="text-sm text-ns-muted">Latest observation {shortDate(report.day)}. History starts {shortDate(report.first)}.</p>
          <Panel title="Rising fastest" description="Largest gain in TMDb popularity since each title's earliest observation in this period.">
            <DataTable caption="Rising fastest" rows={report.movers} rowKey={row => row.tmdbId} empty="Risers appear after two daily observations." columns={[
              { label: 'Title', render: name },
              { label: 'Popularity', align: 'right', render: row => decimal(row.popularity) },
              { label: 'Before', align: 'right', render: row => decimal(row.before) },
              { label: 'Gain', align: 'right', render: row => <strong>+{decimal(row.popularity - row.before)}</strong> },
              { label: 'New votes', align: 'right', render: row => number(row.newVotes) },
              { label: 'Since', align: 'right', render: row => <span className="whitespace-nowrap">{shortDate(row.since)}</span> },
            ]} />
          </Panel>
          <Panel title="Trending today" action={<ExportLink dataset="snapshots" range={range.value} />}>
            <DataTable caption="Trending today" rows={report.trending} rowKey={row => row.tmdbId} empty="No trending titles in the latest observation." columns={[
              { label: 'Rank', render: row => row.rank },
              { label: 'Title', render: name },
              { label: 'Released', render: row => <span className="whitespace-nowrap">{row.releaseDate ?? '—'}</span> },
              { label: 'Genres', render: row => row.genres.slice(0, 2).join(', ') || '—' },
              { label: 'Streaming in US', render: row => row.streamingUs.slice(0, 2).join(', ') || '—' },
              { label: 'Score', align: 'right', render: row => decimal(row.voteAverage) },
              { label: 'Votes', align: 'right', render: row => number(row.voteCount) },
              ...(media === 'movie' ? [
                { label: 'Budget', align: 'right' as const, render: (row: (typeof report.trending)[number]) => compactMoney(row.budget) },
                { label: 'Box office', align: 'right' as const, render: (row: (typeof report.trending)[number]) => compactMoney(row.revenue) },
                { label: 'Saved here', align: 'right' as const, render: (row: (typeof report.trending)[number]) => number(row.saves) },
              ] : []),
            ]} />
          </Panel>
          <div className="grid gap-6 md:grid-cols-2">
            <Panel title="Genres on the charts" description="Trending and popular titles in the latest observation."><Distribution rows={report.genres} /></Panel>
            <Panel title="Where chart titles stream" description="US subscription services."><Distribution rows={report.streaming} /></Panel>
            <Panel title={media === 'tv' ? 'Networks and studios' : 'Studios'}><Distribution rows={report.studios} /></Panel>
            <Panel title="Countries of origin"><Distribution rows={report.countries} /></Panel>
          </div>
          <p className="text-sm text-ns-muted">
            This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability comes from JustWatch.
          </p>
        </div>
      )}
    </>
  )
}
