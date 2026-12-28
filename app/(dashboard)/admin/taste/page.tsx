import type { Metadata } from 'next'
import { Distribution, Panel } from '@/components/audience/Analytics'
import { AdminHeader, DataTable, decimal, number, TitleLink } from '@/components/admin/ui'
import { requireAdminPage } from '@/lib/admin-page'
import { parseRange, type AdminSearchParams } from '@/lib/admin-range'
import { PRO_GENRE_NAMES } from '@/lib/pro-features'
import { tasteReport } from '@/services/admin-platform'

export const metadata: Metadata = { title: 'Taste' }

const DNA_LABELS = {
  suspenseScore: 'Suspense', emotionalImpactScore: 'Emotional impact', complexityScore: 'Complexity', humorScore: 'Humor',
  realismScore: 'Realism', actionScore: 'Action', darknessScore: 'Darkness',
} as const

export default async function TastePage({ searchParams }: { searchParams: AdminSearchParams }) {
  await requireAdminPage()
  const range = parseRange((await searchParams).range)
  const report = await tasteReport(range)
  const none = 'No ratings in this period.'
  const language = new Intl.DisplayNames('en', { type: 'language' })
  return (
    <>
      <AdminHeader title="Taste." range={range} description="What members like, from the ratings they gave in this period. Movie DNA and personalities describe all members to date." />
      <div className="space-y-6">
        <Panel title="Genre trends" description="Each member contributes one average per genre. Change compares the preceding period of equal length when both have at least five members. Today is still in progress.">
          <DataTable caption="Genre trends" rows={report.genres.filter(row => row.members >= 5)} rowKey={row => row.genreId}
            empty="A genre needs ratings from five members to show trends." columns={[
              { label: 'Genre', render: row => PRO_GENRE_NAMES[row.genreId] ?? `Genre ${row.genreId}` },
              { label: 'Member avg', align: 'right', render: row => decimal(row.memberMean) },
              { label: 'Change (pts)', align: 'right', render: row => row.previous === null ? '—' :
                new Intl.NumberFormat('en', { signDisplay: 'exceptZero', maximumFractionDigits: 1 }).format(row.memberMean - row.previous) },
              { label: 'Saves', align: 'right', render: row => number(row.saves) },
              { label: 'Scored 80+', align: 'right', render: row => decimal(100 * row.favorites / row.ratings) + '%' },
              { label: 'Scored 40 or less', align: 'right', render: row => decimal(100 * row.low / row.ratings) + '%' },
            ]} />
        </Panel>
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Most divisive films" description="Largest standard deviation in scores out of 100. Includes films with at least ten ratings.">
            <DataTable caption="Most divisive films" rows={report.divided} rowKey={row => row.tmdbId} empty="No film has ten ratings in this period yet." columns={[
              { label: 'Film', render: row => <TitleLink id={row.tmdbId} title={row.title} /> },
              { label: 'Spread', align: 'right', render: row => decimal(row.spread) },
              { label: 'Avg score', align: 'right', render: row => decimal(row.score) },
              { label: 'Ratings', align: 'right', render: row => number(row.ratings) },
            ]} />
          </Panel>
          <Panel title="What members rated" description="Optional scores out of ten. Each average includes only ratings that scored that aspect.">
            <DataTable caption="Rating details" rows={report.aspects} rowKey={row => row.label} empty="No detailed ratings in this period." columns={[
              { label: 'Aspect', render: row => row.label },
              { label: 'Avg score', align: 'right', render: row => decimal(row.score) },
              { label: 'Responses', align: 'right', render: row => number(row.count) },
            ]} />
          </Panel>
          <Panel title="Running time" description="Ratings by film length, where known.">
            <Distribution empty={none} rows={report.durations} />
          </Panel>
        </div>
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Genres" description="A film counts once for each of its genres.">
            <DataTable caption="Genres" rows={report.genres} rowKey={row => row.genreId} empty={none} columns={[
              { label: 'Genre', render: row => PRO_GENRE_NAMES[row.genreId] ?? `Genre ${row.genreId}` },
              { label: 'Ratings', align: 'right', render: row => number(row.ratings) },
              { label: 'Members', align: 'right', render: row => number(row.members) },
              { label: 'Avg score', align: 'right', render: row => decimal(row.score, 0) },
            ]} />
          </Panel>
          <Panel title="Best loved films" description="Highest average score among films with at least three ratings.">
            <DataTable caption="Best loved films" rows={report.loved} rowKey={row => row.tmdbId} empty="No film has three ratings in this period yet." columns={[
              { label: 'Film', render: row => <TitleLink id={row.tmdbId} title={row.title} /> },
              { label: 'Avg score', align: 'right', render: row => decimal(row.score, 0) },
              { label: 'Ratings', align: 'right', render: row => number(row.ratings) },
            ]} />
          </Panel>
        </div>
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          <Panel title="Scores given">
            <Distribution empty={none} rows={report.scores.map(row => ({ label: `${row.bucket * 10 + 1} to ${row.bucket * 10 + 10}`, count: row.count }))} />
          </Panel>
          <Panel title="Release decades"><Distribution empty={none} rows={report.decades} /></Panel>
          <Panel title="Original languages">
            <Distribution empty={none} rows={report.languages.map(row => ({ ...row, label: /^[a-z]{2,3}$/.test(row.label) ? language.of(row.label) ?? row.label : row.label }))} />
          </Panel>
          <Panel title="Average Movie DNA" description={`Out of 10, across ${number(report.dna._count)} members with ratings.`}>
            {report.dna._count ? (
              <dl className="divide-y divide-ns-border text-sm">
                {(Object.keys(DNA_LABELS) as Array<keyof typeof DNA_LABELS>).map(key => (
                  <div key={key} className="flex justify-between py-2.5">
                    <dt className="text-ns-muted">{DNA_LABELS[key]}</dt>
                    <dd className="font-semibold tabular-nums text-ns-text">{decimal(report.dna._avg[key])}</dd>
                  </div>
                ))}
              </dl>
            ) : <p className="text-base text-ns-muted">No member has Movie DNA yet.</p>}
          </Panel>
          <Panel title="Personalities">
            <Distribution empty="No personalities assigned yet." rows={report.personalities.map(row => ({ label: row.primaryType.replaceAll('-', ' '), count: row._count }))} />
          </Panel>
          <Panel title="Response to recommendations">
            <Distribution empty="No recommendation feedback in this period." rows={report.feedback.map(row => ({ label: row.feedback, count: row._count })).sort((a, b) => b.count - a.count)} />
          </Panel>
        </div>
      </div>
    </>
  )
}
