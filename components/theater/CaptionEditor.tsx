'use client'

import { useState } from 'react'
import { fieldClass, theaterRequest } from './TheaterShared'

export type UploadPreview = { url: string; captions: string | null; pending: boolean; automatic: boolean }

export default function CaptionEditor({ id, initial }: { id: string; initial: UploadPreview }) {
  const [saved, setSaved] = useState(initial.captions ?? '')
  const [text, setText] = useState(saved)
  const [pending, setPending] = useState(initial.pending)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState(false)

  async function update(action: 'generate' | 'save' | 'check' | 'cancel') {
    setBusy(true)
    setMessage('')
    try {
      const result = await theaterRequest<{ pending: boolean; draft?: string }>(
        `/api/theater/uploads/${id}/captions`, { action, text: action === 'save' ? text : undefined })
      setPending(result.pending)
      if (result.draft) {
        setDraft(true)
        setText(result.draft)
        setMessage('Review the English track and save to publish.')
      } else if (result.pending) {
        setMessage('Generating captions. Check again in a few minutes.')
      } else {
        setDraft(false)
        if (action === 'save') setSaved(text)
        else setText(saved)
        setMessage(action === 'cancel' ? 'Draft discarded.' : text ? 'Captions saved.' : 'Captions removed.')
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Try again.')
    } finally {
      setBusy(false)
    }
  }

  const control = 'min-h-11 rounded-full bg-ns-surface-3 px-4 text-sm font-semibold text-ns-text disabled:opacity-50'
  return (
    <details className="rounded-xl bg-ns-surface-2 p-4">
      <summary className="cursor-pointer font-semibold text-ns-text">English captions · {pending ? 'Draft pending' : saved ? 'Published' : 'Optional'}</summary>
      <p className="my-3 text-sm text-ns-muted">Paste a WebVTT track. Saving changes captions for every screening of this upload. Clear the editor and save to remove them.</p>
      <textarea className={fieldClass + ' font-mono text-sm'} aria-label="English WebVTT captions" rows={7} disabled={busy}
        value={text} maxLength={500000} onChange={e => setText(e.target.value)}
        placeholder={'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n[Rain falling]'} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy || (text === saved && !draft)} className={control}
          onClick={() => void update('save')}>Save captions</button>
        {pending && <>
          {!draft && <button type="button" className={control} disabled={busy || text !== saved} onClick={() => void update('check')}>Check draft</button>}
          <button type="button" className={control} disabled={busy || (text !== saved && !draft)} onClick={() => void update('cancel')}>Discard Mux draft</button>
        </>}
      </div>
      {!pending && initial.automatic && <div className="mt-4 border-t border-ns-border pt-4">
        <p className="mb-2 text-sm text-ns-muted">Generate an English draft by sending this video to Mux. Saving or discarding deletes the Mux copy. Unfinished drafts expire during scheduled cleanup after 24 hours. Provider charges may apply.</p>
        <button type="button" disabled={busy || text !== saved} className={control} onClick={() => void update('generate')}>Send to Mux for captions</button>
      </div>}
      <p role="status" className="mt-2 text-sm text-ns-text">{busy ? 'Working…' : message}</p>
    </details>
  )
}
