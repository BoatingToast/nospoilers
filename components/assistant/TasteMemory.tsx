'use client'

import { LumiResearch } from './LumiResearch'
import { useEffect, useState } from 'react'
import { label, validTaste } from '@/lib/lumi'

const chip = 'rounded-full border border-ns-border px-3 py-1.5 text-xs font-medium hover:border-ns-secondary disabled:opacity-50'

export function TasteMemory({ changes, onReview }: { changes: string[]; onReview: () => void }) {
  const [saved, setSaved] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const [research, setResearch] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/lumi/memory', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error()
        const values = await response.json()
        if (!controller.signal.aborted) setSaved(values)
      }).catch(() => {
        if (!controller.signal.aborted) setError('Couldn’t load saved tastes.')
      }).finally(() => setLoaded(true))
    return () => controller.abort()
  }, [])

  async function update(key: string, action: 'save' | 'forget') {
    setPending(true)
    setError('')
    try {
      const response = await fetch('/api/lumi/memory', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, action }),
      })
      if (!response.ok) throw new Error()
      setSaved(await response.json())
      window.dispatchEvent(new Event('lumi-taste-change'))
    } catch {
      setError('Couldn’t update memory. Try again.')
    } finally {
      setPending(false)
    }
  }

  const suggestions = changes.filter(key => validTaste(key) && !saved.includes(key))
  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <button className="min-h-8 font-semibold text-ns-secondary-readable" aria-expanded={open}
          onClick={() => { setResearch(false); setOpen(!open) }}>Taste memory {saved.length || ''} {open ? '▴' : '▾'}</button>
        {!open && <button className="min-h-8 px-1 text-ns-muted underline underline-offset-4"
          onClick={() => { setResearch(true); setOpen(true) }}>Research settings</button>}
        {!open && suggestions.map(key => (
          <button className={chip} key={key} disabled={pending || !loaded}
            onClick={() => void update(key, 'save')}>Remember · {label(key)}</button>
        ))}
      </div>
      {open && <div className="max-h-40 space-y-2 overflow-auto rounded-xl bg-ns-surface-2 p-3">
        {research && <LumiResearch />}
        <p className="text-ns-muted">Saved tastes carry across chats and Discover. Time limits stay in this chat.</p>
        <div className="flex flex-wrap gap-1">
          {saved.map(key => <span className="flex items-center rounded-xl bg-ns-surface pl-2" key={key}>
            {label(key)}
            <button className="p-2 text-ns-secondary-readable" disabled={pending} aria-label={'Reverse ' + label(key)}
              onClick={() => void update(key.startsWith('-') ? key.slice(1) : '-' + key, 'save')}>Reverse</button>
            <button className="p-2" disabled={pending} aria-label={'Forget ' + label(key)}
              onClick={() => void update(key, 'forget')}>×</button>
          </span>)}
          {suggestions.map(key => <button className={chip} key={key} disabled={pending || !loaded}
            onClick={() => void update(key, 'save')}>Remember · {label(key)}</button>)}
        </div>
        <p>Tell me “I love sci-fi” or “less horror” to add a preference.</p>
        {!research && <LumiResearch />}
        <button className="underline" onClick={onReview}>Review Taste Lab</button>
      </div>}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
