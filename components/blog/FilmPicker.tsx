'use client'

import { useState, useEffect } from 'react'
import type { Section } from '@/lib/blog'
import type { TMDbMovie } from '@/types'

export default function FilmPicker({ film, change }: { film: Section['film']; change: (movie: Section['film']) => void }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<TMDbMovie[]>([])
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!open || search.trim().length < 2) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/movies/search?q=' + encodeURIComponent(search.trim()), { signal: controller.signal })
        if (!response.ok) throw new Error()
        const { results }: { results: TMDbMovie[] } = await response.json()
        if (controller.signal.aborted) return
        const picks = results.filter(m => !m.adult && m.title).slice(0, 5)
        setResults(picks)
        setStatus(picks.length ? '' : 'No matches. Try the original title.')
      } catch {
        if (!controller.signal.aborted) setStatus('Film search is unavailable. You can keep writing.')
      }
    }, 400)
    return () => { clearTimeout(timer); controller.abort() }
  }, [open, search])
  if (film) return <button type="button" className="min-h-11 max-w-full break-words text-left font-semibold text-ns-secondary-readable" onClick={() => change(null)}>Remove film · {film.title} ×</button>
  return (
    <div>
      <button type="button" aria-expanded={open} className="min-h-11 font-semibold text-ns-secondary-readable" onClick={() => setOpen(!open)}>{open ? 'Close film search' : '+ Link a film'}</button>
      {open && <div className="mb-3 rounded-xl bg-ns-bg p-3">
        <input type="search" aria-label="Find a movie" maxLength={80} placeholder="Search by movie title" className="w-full border-b border-ns-border-strong bg-transparent p-2 text-base text-ns-text"
          value={search} onChange={e => {
            setSearch(e.target.value)
            setResults([])
            setStatus(e.target.value.trim().length > 1 ? 'Searching…' : '')
          }} />
        <p className="text-ns-muted" role="status">{status}</p>
        {results.map(m => <button key={m.id} type="button" className="block w-full rounded-lg p-3 text-left text-ns-text hover:bg-ns-surface-2"
          onClick={() => { change({ id: m.id, title: m.title }); setOpen(false); setSearch(''); setResults([]) }}>
          {m.title} <span className="text-ns-muted">{m.release_date?.slice(0, 4)}</span>
        </button>)}
      </div>}
    </div>
  )
}
