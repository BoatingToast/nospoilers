'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { radarLabel, type Brief } from '@/lib/lumi'
import type { Reply } from './picks'

const chip = 'min-h-8 rounded-full border border-ns-border bg-ns-surface px-3 text-xs font-semibold hover:border-ns-secondary disabled:opacity-50'

async function post(path: string, body: object) {
  const response = await fetch('/api/lumi/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error()
  return response.json()
}

export function PickFeedback({ id, title }: { id: number; title: string }) {
  const [liked, setLiked] = useState<boolean>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)

  async function respond(like: boolean) {
    setPending(true)
    setError(false)
    try {
      await post('feedback', { id, like })
      setLiked(like)
      window.dispatchEvent(new CustomEvent('lumi-taste-change', { detail: id }))
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  return <div role="group" aria-label={'Tune recommendations for ' + title} className="flex flex-wrap gap-1.5">
    {[true, false].map(like => <button key={String(like)}
      className={chip + ' aria-pressed:border-ns-secondary aria-pressed:text-ns-secondary-readable'}
      disabled={pending || liked === like} aria-pressed={liked === like} onClick={() => void respond(like)}>
      {liked === like && '✓ '}{like ? 'More like this' : 'Less like this'}
    </button>)}
    {liked !== undefined && <span role="status" className="w-full text-xs text-ns-muted">Saved for future picks.</span>}
    {error && <span role="alert" className="text-xs">Couldn’t save. Try again.</span>}
  </div>
}

export function TrackPicks({ brief, seen }: { brief: Brief; seen: number[] }) {
  const [status, setStatus] = useState('')
  async function save() {
    setStatus('busy')
    try {
      const { state } = await post('radar', { action: 'save', brief, seen })
      setStatus(state)
      window.dispatchEvent(new Event('lumi-radar-change'))
    } catch {
      setStatus('error')
    }
  }
  return <div className="space-y-2 rounded-xl bg-ns-surface-2 p-3 text-xs">
    <p className="font-semibold">Lumi Radar · {radarLabel(brief)}</p>
    {['saved', 'paused', 'active', 'limit'].includes(status)
      ? <Link href="/discover#lumi-radar" className="block underline">
        {status === 'limit' ? 'Three searches saved. Manage Radar' : status === 'paused' ? 'Already paused. Resume in Discover' : 'Tracking daily · Manage in Discover'} →
      </Link>
      : <>
        <p className="text-ns-muted">Check daily and notify me in the app when new matches turn up.</p>
        <button className={chip} disabled={status === 'busy'} onClick={() => void save()}>
          {status === 'busy' ? 'Saving…' : status === 'error' ? 'Couldn’t save · Retry' : 'Track daily'}
        </button>
      </>}
  </div>
}

type Radar = {
  id: string; name: string; paused: boolean; checkedAt: string | null
  matches: NonNullable<Reply['films']>
}

export function RadarShelf({ owner }: { owner: string }) {
  const [rules, setRules] = useState<Radar[]>([])
  const [busy, setBusy] = useState('')
  const [status, setStatus] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const changed = () => setRevision(value => value + 1)
    window.addEventListener('lumi-radar-change', changed)
    fetch('/api/lumi/radar', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error()
        const rows = await response.json()
        if (!controller.signal.aborted) setRules(rows)
      }).catch(() => { if (!controller.signal.aborted) setStatus('Couldn’t load Radar. Refresh to retry.') })
    return () => {
      controller.abort()
      window.removeEventListener('lumi-radar-change', changed)
    }
  }, [owner, revision])

  async function change(id: string, action: string) {
    setBusy(id)
    setStatus('')
    try {
      const result = await post('radar', { id, action })
      setStatus(result.state === 'checked' ? 'Already checked today. Lumi will try again tomorrow.' : '')
      setRevision(value => value + 1)
    } catch {
      setStatus('Couldn’t update Radar. Try again.')
    } finally {
      setBusy('')
    }
  }

  if (!rules.length && !status) return null
  return <section id="lumi-radar" aria-label="Lumi Radar" className="scroll-mt-24 space-y-4">
    <h2 className="font-display text-3xl text-ns-text sm:text-4xl">Lumi Radar</h2>
    {rules.map(rule => <article key={rule.id} className="rounded-2xl border border-ns-border bg-ns-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">{rule.name}</h3>
          <p className="mt-1 text-xs text-ns-muted">{rule.paused ? 'Paused' : rule.checkedAt
            ? 'Daily · Last checked ' + new Date(rule.checkedAt).toLocaleDateString() : 'Daily · Awaiting first check'}</p>
        </div>
        <div className="flex gap-2">
          {!rule.paused && <button disabled={!!busy} className={chip} onClick={() => void change(rule.id, 'check')}>
            {busy === rule.id ? 'Working…' : 'Check now'}</button>}
          <button className={chip} disabled={!!busy} onClick={() => void change(rule.id, rule.paused ? 'resume' : 'pause')}>{rule.paused ? 'Resume' : 'Pause'}</button>
          <button className={chip} disabled={!!busy} onClick={() => void change(rule.id, 'delete')}>Delete</button>
        </div>
      </div>
      {rule.matches.length ? <div className="mt-4 grid gap-3 md:grid-cols-3">
        {rule.matches.map(film => <div key={film.id} className="space-y-2 border-t border-ns-border pt-3">
          <Link className="block hover:text-ns-secondary-readable" href={'/movie/' + film.id}>
            <strong>{film.title}</strong> {film.year || ''}
            <span className="mt-1 block text-xs leading-5 text-ns-muted">{film.detail}</span>
          </Link>
          <PickFeedback id={film.id} title={film.title} />
        </div>)}
      </div> : <p className="mt-3 text-sm text-ns-muted">New matches will appear here.</p>}
    </article>)}
    {status && <p role="status">{status}</p>}
  </section>
}
