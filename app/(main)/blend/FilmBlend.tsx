'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import Button from '@/components/ui/Button'
import { tmdbImageUrl } from '@/lib/utils'
import type { Film, Mix } from '@/lib/recommender/blend'

const examples = [
  ['The Matrix', 'Inception', 603, 27205],
  ['Spirited Away', 'The Grand Budapest Hotel', 129, 120467],
  ['Dune', 'Interstellar', 438631, 157336],
] as const

async function read<T>(params: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/blend?' + params, { signal })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Try again shortly.')
  return data
}

function Picker({ label, film, other, choose }: {
  label: string; film: Film | null; other: number | undefined; choose: (film: Film | null) => void
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Film[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!query.trim()) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      read<Film[]>('q=' + encodeURIComponent(query), controller.signal)
        .then(items => { if (!controller.signal.aborted) setResults(items.filter(item => item.id !== other)) })
        .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    }, 220)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, other])
  function update(text: string) {
    setQuery(text)
    setResults(null)
    setFailed(false)
  }
  return (
    <div className="min-w-0 flex-1">
      <label className="mb-2 block text-sm font-medium text-ns-muted" htmlFor={label.replace(' ', '-')}>{label}</label>
      {film ? (
        <div className="flex min-h-14 items-center justify-between gap-2 rounded-xl border border-ns-secondary bg-ns-secondary/10 px-4">
          <span className="font-semibold">{film.title} <span className="text-sm font-normal text-ns-muted">{film.year}</span></span>
          <button className="py-3 text-sm text-ns-secondary-readable hover:underline" onClick={() => choose(null)}>Change</button>
        </div>
      ) : (
        <>
          <input id={label.replace(' ', '-')} type="search" autoComplete="off" maxLength={100} placeholder="Search by title"
            className="min-h-14 w-full rounded-xl border border-ns-border-strong bg-ns-bg px-4"
            value={query} onChange={event => update(event.target.value)} />
          {query.trim() && (
            <div className="mt-2 rounded-xl border border-ns-border bg-ns-bg p-2">
              {results?.map(item => (
                <button key={item.id} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left hover:bg-ns-surface-2"
                  onClick={() => { update(''); choose(item) }}>
                  {item.title} <span className="text-sm text-ns-muted">{item.year}</span>
                </button>
              ))}
              {!results?.length && <p className="p-2 text-sm text-ns-muted" role="status">
                {failed ? 'Search unavailable. Try again.' : results ? 'No other matches. Try a different title.' : 'Searching…'}
              </p>}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default function FilmBlend({ initial }: { initial: string }) {
  const params = new URLSearchParams(initial)
  const [a, setA] = useState<Film | null>(null)
  const [b, setB] = useState<Film | null>(null)
  const [weight, setWeight] = useState(Number(params.get('weight') ?? 50))
  const [minutes, setMinutes] = useState(params.get('minutes') ?? '0')
  const [solo, setSolo] = useState(params.get('solo') === '1')
  const [request, setRequest] = useState(initial)
  const [mix, setMix] = useState<Mix | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(Boolean(initial))
  const [hidden, setHidden] = useState<number[]>([])
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        if (new URLSearchParams(request).has('b')) {
          const result = await read<Mix>(request, signal)
          if (signal.aborted) return
          setA(result.seeds[0])
          setB(result.seeds[1])
          setMix(result)
        } else {
          const film = await read<Film>(request, signal)
          if (!signal.aborted) setA(film)
        }
      } catch (failure) {
        if (!signal.aborted) setError(failure instanceof Error ? failure.message : 'Try again shortly.')
      } finally {
        if (!signal.aborted) setBusy(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [request])

  function change(nextA: Film | null, nextB: Film | null) {
    setRequest('')
    setBusy(false)
    setMix(null)
    setError('')
    setA(nextA)
    setB(nextB)
    setHidden([])
    setCopied(false)
    window.history.replaceState(null, '', '/blend')
  }

  function run(first: number, second: number, skip: number[] = []) {
    const next = new URLSearchParams({ a: String(first), b: String(second), weight: String(weight), minutes, solo: solo ? '1' : '0' })
    setCopied(false)
    setHidden(skip)
    setError('')
    window.history.replaceState(null, '', '/blend?' + next)
    if (skip.length) next.set('skip', skip.join(','))
    if (next.toString() === request && mix) return
    setBusy(true)
    setMix(null)
    setRequest(next.toString())
  }

  return (
    <>
      <section className="mt-8 rounded-3xl border border-ns-border bg-ns-surface p-5 sm:p-8" aria-label="Choose your films">
        <div className="flex flex-col gap-4 sm:flex-row">
          <Picker label="First film" film={a} other={b?.id} choose={film => change(film, b)} />
          <span aria-hidden className="hidden pt-9 text-3xl text-ns-secondary-readable sm:block">+</span>
          <Picker label="Second film" film={b} other={a?.id} choose={film => change(a, film)} />
        </div>
        {!a && !b && !busy && <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ns-muted">Try a pair</span>
          {examples.map(([left, right, first, second]) => (
            <button className="rounded-full bg-ns-surface-2 px-4 py-2 text-left hover:bg-ns-surface-3" key={first}
              onClick={() => run(first, second)}>{left} + {right}</button>
          ))}
        </div>}
        {a && b && <div className="mt-7">
          <div className="flex justify-between gap-4 text-sm text-ns-muted">
            <span>{100-weight}% {a.title}</span><span className="text-right">{weight}% {b.title}</span>
          </div>
          <input type="range" min={10} max={90} step={10} value={weight} aria-label="Weight of second film"
            className="my-2 h-6 w-full accent-ns-secondary" onChange={event => setWeight(Number(event.target.value))} />
          <div className="flex flex-wrap items-center gap-4">
            <select aria-label="Maximum runtime" className="min-h-11 rounded-lg border border-ns-border-strong bg-ns-bg px-3"
              value={minutes} onChange={event => setMinutes(event.target.value)}>
              <option value="0">Any runtime</option>
              {[90, 120, 150].map(time => <option key={time} value={time}>Up to {time} min</option>)}
            </select>
            <label className="flex items-center gap-2 text-sm">
              <input className="size-4 accent-ns-secondary" type="checkbox" checked={solo} onChange={event => setSolo(event.target.checked)} />
              Avoid known franchise links
            </label>
            <Button className="w-full sm:ml-auto sm:w-auto" disabled={busy} onClick={() => run(a.id, b.id)}>
              {mix ? 'Update blend' : 'Blend films'}
            </Button>
          </div>
        </div>}
      </section>
      <div role="status" className="mt-5 text-ns-muted">
        {busy ? 'Finding connections…' : error || (mix && !mix.picks.length ? 'No matches left. Try a longer runtime or reset the blend.' : '')}
      </div>
      {mix && a && b && <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-3xl">Your blend</h2>
          <div className="flex gap-4 text-sm text-ns-secondary-readable">
            {hidden.length > 0 && <button onClick={() => run(a.id, b.id)}>Reset skips ({hidden.length})</button>}
            <button onClick={async () => {
              try {
                await navigator.clipboard.writeText(window.location.href)
                setCopied(true)
              } catch { setError('Copy the link from the address bar.') }
            }}>{copied ? 'Link copied' : 'Copy blend link'}</button>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {mix.picks.map(pick => (
            <article key={pick.id} className="flex gap-4 rounded-2xl border border-ns-border bg-ns-surface p-4">
              <Link href={`/movie/${pick.id}`} className="relative aspect-[2/3] w-24 shrink-0 self-start overflow-hidden rounded-lg bg-ns-surface-2 sm:w-32" tabIndex={-1} aria-hidden>
                <Image fill className="object-cover" sizes="128px" alt="" src={tmdbImageUrl(pick.poster, 'w342')} />
              </Link>
              <div className="flex min-w-0 flex-col">
                <Link href={`/movie/${pick.id}`} className="text-lg font-bold leading-tight hover:underline">{pick.title}</Link>
                <p className="mb-3 mt-1 text-sm text-ns-muted">{pick.year}{pick.minutes ? ' · ' + pick.minutes + ' min' : ''}</p>
                {pick.reasons.map((reason, i) => reason && <p key={i} className="mb-2 text-sm text-ns-muted">
                  <span className="font-semibold text-ns-secondary-readable">{mix.seeds[i].title}</span> · {reason}
                </p>)}
                <div className="mt-auto flex flex-wrap gap-x-4 pt-2 text-sm">
                  <button className="min-h-10 text-ns-text hover:underline" onClick={() => run(pick.id, b.id)}>Replace first</button>
                  <button className="min-h-10 text-ns-text hover:underline" onClick={() => run(a.id, pick.id)}>Replace second</button>
                  {hidden.length < 40 && <button className="min-h-10 text-ns-muted hover:underline"
                    onClick={() => run(a.id, b.id, [...hidden, pick.id])}>Skip</button>}
                </div>
              </div>
            </article>
          ))}
        </div>
      </>}
      <details className="mt-8 max-w-2xl text-sm leading-relaxed text-ns-muted">
        <summary className="cursor-pointer text-ns-text">How Film Blend works</summary>
        <p className="mt-2">We trained a model on shared film credits, genre, timing and aggregate Wikipedia reading patterns.
          It searches 40,000 films and boosts titles connected to both picks. The slider changes how much each film influences the ranking.
          Runtime filters use known Wikidata durations. The link shares your films and settings. Skips stay in this tab.</p>
      </details>
    </>
  )
}
