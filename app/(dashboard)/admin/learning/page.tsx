import type { Metadata } from 'next'
import { Panel, Stat } from '@/components/audience/Analytics'
import { AdminHeader, DataTable, decimal, number, share } from '@/components/admin/ui'
import { requireAdminPage } from '@/lib/admin-page'
import { FEATURES, MIN_OBSERVATIONS, MIN_PEOPLE, MIN_POSITIVES } from '@/lib/recommender/learner'
import { getFilmGraph } from '@/services/film-graph'
import { learningReport } from '@/services/recommendation-learning'

export const metadata: Metadata = { title: 'Recommendation learning' }

const SIGNALS: Record<(typeof FEATURES)[number], string> = {
  connections: 'TMDb connections',
  readers: 'Film graph',
  content: 'Shared makers and themes',
  genres: 'Genre taste',
  quality: 'Quality',
  familiarity: 'How well known',
}

export default async function LearningPage() {
  await requireAdminPage()
  const [data, graph] = await Promise.all([learningReport(), getFilmGraph()])
  const latest = data.runs[0]
  return (
    <>
      <AdminHeader title="Recommendation learning." description="What members do with the films they see, and whether the ranking learned from it beats the shipped one. A model is used only while it wins, and one member in ten always keeps the shipped ranking for comparison." />
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Ranking in use" value={latest?.accepted ? 'Learned' : 'Shipped'} detail={latest?.reason ?? 'The nightly job has not run yet.'} />
          <Stat label="Films seen on screen" value={number(data.seen)} detail={`${share(data.seen, data.stored)} of films sent`} />
          <Stat label="Film graph" value={graph.size ? number(graph.size) : 'Missing'} detail={graph.size ? `Version ${graph.version}` : 'Rebuild it with ml/film_graph'} />
        </div>
        <Panel title="Learned against shipped" description="Share of seen films that members saved, liked, opened, or rated highly. Small groups swing widely, so wait for hundreds of films in each row.">
          <DataTable caption="Response by group" rows={[{ name: 'Learning group', ...data.learned }, { name: 'Always shipped', ...data.control }]} rowKey={row => row.name} empty="No outcomes yet." columns={[
            { label: 'Group', render: row => row.name },
            { label: 'Members', align: 'right', render: row => number(row.people) },
            { label: 'Films seen', align: 'right', render: row => number(row.films) },
            { label: 'Positive', align: 'right', render: row => share(row.positives, row.films) },
          ]} />
        </Panel>
        {latest?.accepted && (
          <Panel title="What members respond to" description="How far each signal has moved from its shipped weight. Zero means no change.">
            <DataTable caption="Learned corrections" rows={FEATURES.map((name, index) => ({ name, change: latest.mean[index + 1] }))} rowKey={row => row.name} empty="No corrections." columns={[
              { label: 'Signal', render: row => SIGNALS[row.name] },
              { label: 'Change', align: 'right', render: row => `${row.change > 0 ? '+' : ''}${decimal(row.change, 2)}` },
            ]} />
          </Panel>
        )}
        <Panel title="Nightly training" description={`Needs ${MIN_OBSERVATIONS} outcomes, ${MIN_POSITIVES} of them positive, from ${MIN_PEOPLE} members. Lower prediction error is better.`}>
          <DataTable caption="Training runs" rows={data.runs} rowKey={row => row.id} empty="No runs yet." columns={[
            { label: 'Date', render: row => <span className="whitespace-nowrap tabular-nums">{row.createdAt.toISOString().slice(0, 10)}</span> },
            { label: 'Result', render: row => <span className={row.accepted ? 'font-semibold text-ns-success' : 'text-ns-muted'}>{row.accepted ? 'In use' : 'Not used'}</span> },
            { label: 'Outcomes', align: 'right', render: row => number(row.observations) },
            { label: 'Shipped error', align: 'right', render: row => decimal(row.shippedLoss, 3) },
            { label: 'Learned error', align: 'right', render: row => decimal(row.learnedLoss, 3) },
          ]} />
        </Panel>
      </div>
    </>
  )
}
