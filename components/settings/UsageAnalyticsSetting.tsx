'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Toggle } from './FormControls'

export default function UsageAnalyticsSetting() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    fetch('/api/settings/usage')
      .then(response => { if (!response.ok) throw new Error(); return response.json() })
      .then(data => setEnabled(data.enabled))
      .catch(() => setError('This setting could not be loaded. Refresh the page to try again.'))
  }, [])

  async function save(next: boolean) {
    setSaving(true)
    setError('')
    try {
      const response = await fetch('/api/settings/usage', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: next }),
      })
      if (!response.ok) throw new Error()
      setEnabled(next)
    } catch {
      setError('Your choice was not saved. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mt-10 rounded-2xl bg-ns-surface p-6 sm:px-8">
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <h2 id="usage-analytics" className="font-heading text-lg font-bold text-ns-text">Usage analytics</h2>
          <p id="usage-analytics-detail" className="mt-0.5 max-w-xl text-sm text-ns-muted">
            Let NoSpoilers record the pages, searches, and films you open to improve the product. Turning this off also
            deletes the usage history linked to your account.{' '}
            <Link href="/privacy" className="font-semibold text-ns-secondary-readable hover:underline">What we collect</Link>
          </p>
        </div>
        <Toggle checked={enabled === true} disabled={enabled === null || saving} onChange={save}
          labelledBy="usage-analytics" describedBy="usage-analytics-detail" />
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-ns-danger">{error}</p>}
    </section>
  )
}
