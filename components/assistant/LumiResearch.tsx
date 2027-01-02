'use client'

import { useEffect, useState } from 'react'

type Consent = { since: string | null; labels: string[] }

export function LumiResearch() {
  const [state, setState] = useState<Consent>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/lumi/research', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!controller.signal.aborted) setState(data)
      }).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [])

  async function toggle(enabled: boolean) {
    setBusy(true)
    setError(false)
    try {
      const response = await fetch('/api/lumi/research', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
      })
      if (!response.ok) throw new Error()
      const { since } = await response.json()
      setState(previous => ({ since, labels: since ? previous?.labels ?? [] : [] }))
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return <section className="space-y-2 border-t border-ns-border py-3" aria-label="Filmmaker research">
    <strong>Filmmaker research · {state ? state.since ? 'On' : 'Off' : '…'}</strong>
    <p className="leading-5">Share labels for future requests and reactions to Lumi picks for up to 90 days, including genre, mood, runtime and viewing occasion.
      Labels are linked to your account. Filmmakers see groups of 20+ viewers. Chat text and movie titles stay out of reports.</p>
    {state?.since && <p>Your labels · {state.labels.join(' · ') || 'No contributions yet'}</p>}
    {state && <button disabled={busy} className="min-h-9 rounded-xl border border-ns-border px-3 font-semibold hover:border-ns-secondary"
      onClick={() => void toggle(!state.since)}>{state.since ? 'Stop sharing and delete my labels' : 'Opt in to research'}</button>}
    {error && <p role="alert">Couldn’t verify your research settings. Reopen Taste memory to retry.</p>}
  </section>
}
