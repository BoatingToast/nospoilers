'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import Button from '@/components/ui/Button'
import { tmdbImageUrl } from '@/lib/utils'
import type { FinderResult, FoundFilm } from '@/lib/finder'

const examples = [
  'A group of people move through layers of dreams to plant an idea.',
  'A tiny robot cleans up a deserted planet and finds a sprout.',
  'A girl works at a bathhouse after her parents turn into pigs.',
]

export default function MovieFinder() {
  const [text, setText] = useState('')
  const [year, setYear] = useState('')
  const [excluded, setExcluded] = useState<FoundFilm[]>([])
  const [result, setResult] = useState<FinderResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [last, setLast] = useState('')
  const pending = useRef<AbortController | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const changed = last !== text.trim() + '/' + year

  useEffect(() => () => pending.current?.abort(), [])

  async function find(description: string, dismissed: FoundFilm[]) {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/finder', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: description, year: Number(year), exclude: dismissed.map(film => film.id) }),
        signal: controller.signal,
      })
      if (res.status === 429) throw new Error('Too many searches. Try again in a minute.')
      if (!res.ok) throw new Error('Search is temporarily unavailable. Please try again.')
      const data: FinderResult = await res.json()
      if (controller.signal.aborted) return
      setLast(description.trim() + '/' + year)
      setExcluded(dismissed)
      setResult(data)
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Search failed.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  function reset() {
    pending.current?.abort()
    setText('')
    setYear('')
    setResult(null)
    setBusy(false)
    setError('')
    setExcluded([])
    input.current?.focus()
  }

  return (
    <>
      <form className="mt-8 rounded-3xl border border-ns-border bg-ns-surface p-4 sm:p-6"
        onSubmit={event => { event.preventDefault(); void find(text, excluded) }}>
        <label htmlFor="memory" className="text-sm font-semibold text-ns-text">What do you remember?</label>
        <textarea id="memory" ref={input} required minLength={3} maxLength={650} rows={4}
          value={text} onChange={event => setText(event.target.value)}
          className="mt-3 block w-full resize-y rounded-2xl border border-ns-border-strong bg-ns-bg p-4 text-lg leading-relaxed text-ns-text focus:outline-ns-secondary"
          placeholder="There was a train on a frozen planet, and everyone lived in different carriages…"
        />
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-sm text-ns-muted">Approximate release year
            <input type="number" min={1888} max={new Date().getFullYear()} placeholder="Optional" value={year}
              onChange={event => setYear(event.target.value)} className="min-h-11 w-36 rounded-xl border border-ns-border-strong bg-ns-bg px-3 text-base text-ns-text" />
          </label>
          {(text || result) && <button type="button" className="min-h-11 px-2 text-sm text-ns-muted hover:text-ns-text" onClick={reset}>Start over</button>}
          <Button type="submit" disabled={text.trim().length < 3 || busy} className="w-full sm:ml-auto sm:w-auto">
            {busy ? 'Searching scenes…' : result ? 'Search again' : 'Find my movie'}
          </Button>
        </div>
      </form>
      {error && <p role="alert" className="mt-4 text-ns-danger">{error}</p>}
      {!result && !busy && <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold text-ns-muted">Try a memory</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {examples.map((example, i) => (
            <button key={example} className={'rounded-2xl border border-ns-border p-5 text-left leading-relaxed hover:border-ns-secondary ' +
              ['bg-ns-tile-lilac', 'bg-ns-tile-blue', 'bg-ns-tile-green'][i]}
              onClick={() => { setText(example); void find(example, []) }}>
              “{example}”
            </button>
          ))}
        </div>
      </section>}
      <div aria-live="polite" className="mt-8">
        {busy && <p className="text-ns-muted">Comparing your clues with the film catalog…</p>}
        {result && !busy && <>
          <h2 className="font-display text-3xl">{result.matches.length ? result.uncertain ? 'Possible matches' : 'Best matches' : 'No close match yet'}</h2>
          <p className="mt-2 text-ns-muted">{changed ? 'Search again to apply your new clues.' :
            result.uncertain ? 'Add a location, an object, an actor or a second scene to narrow it down.' :
            'The clues below come from your description.'}</p>
          {!result.semantic && <p className="mt-2 text-sm text-ns-muted">Using keyword search while the scene model is unavailable.</p>}
        </>}
      </div>
      {excluded.length > 0 && <div className="mt-4 flex flex-wrap gap-2 text-sm">
        {excluded.map(film => <button key={film.id} className="rounded-full bg-ns-surface-2 px-3 py-2 text-ns-muted"
          disabled={busy} onClick={() => find(text, excluded.filter(item => item.id !== film.id))}>Undo skip · {film.title} ×</button>)}
      </div>}
      {result && !busy && <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {result.matches.map((film, index) => (
          <article key={film.id} className={'flex gap-4 rounded-2xl border bg-ns-surface p-4 ' +
            (!index && !result.uncertain ? 'border-ns-secondary' : 'border-ns-border')}>
            <div className="relative aspect-[2/3] w-24 shrink-0 self-start overflow-hidden rounded-xl bg-ns-surface-2 sm:w-32">
              <Image fill alt="" sizes="128px" className="object-cover" src={tmdbImageUrl(film.poster, 'w342')} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col items-start">
              <Link className="text-xl font-bold leading-tight hover:underline" href={`/movie/${film.id}`}>{film.title}</Link>
              <p className="mt-1 text-sm text-ns-muted">{film.year}</p>
              {film.clues.length > 0 && <p className="my-3 break-words text-sm text-ns-muted">Your clues · {film.clues.join(' · ')}</p>}
              <div className="mt-auto flex flex-wrap gap-x-4 text-sm">
                <Link className="py-3 font-semibold text-ns-secondary-readable hover:underline" href={`/blend?a=${film.id}`}>Blend this film</Link>
                {excluded.length < 36 && <button type="button" className="py-3 text-ns-muted hover:underline"
                  onClick={() => find(text, [...excluded, film])}>Wrong film</button>}
              </div>
              {film.source && <details className="text-xs text-ns-muted">
                <summary className="cursor-pointer">Source</summary>
                <a className="inline-block py-2 underline" href={film.source} target="_blank" rel="noreferrer">Wikipedia contributors · Contains spoilers ↗</a>
              </details>}
            </div>
          </article>
        ))}
      </div>}
    </>
  )
}
