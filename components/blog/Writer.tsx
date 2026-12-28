'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { coverKeys, covers, formatKeys, formats, newStory, readStory, section, wordCount, type Section, type Story } from '@/lib/blog'
import Button from '@/components/ui/Button'
import { CoverImage, Reading } from './Reading'
import FilmPicker from './FilmPicker'

type Saved = { id: string; revision: number; story: Story; published: string | null }
type Action = 'draft' | 'publish' | 'unpublish' | 'delete'
const input = 'w-full min-w-0 rounded-xl border border-ns-border-strong bg-ns-bg px-4 py-3 text-base text-ns-text placeholder:text-ns-subtle focus:border-ns-secondary focus:outline-none focus:ring-1 focus:ring-ns-secondary'
const tool = 'min-h-11 rounded-lg px-3 text-sm font-semibold text-ns-muted hover:bg-ns-surface-2 hover:text-ns-text disabled:opacity-40'

export default function Writer({ initial, username }: { initial: Saved | null; username: string }) {
  const router = useRouter()
  const [story, setStory] = useState<Story | null>(initial?.story ?? null)
  const [saved, setSaved] = useState(initial)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState<Action | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [dirty, setDirty] = useState(false)
  const lock = useRef(false)
  const id = useRef(initial?.id)
  const editNumber = useRef(0)
  const [keys, setKeys] = useState(() => Array.from({ length: 20 }, (_, i) => i))
  const nextKey = useRef(20)

  function change(next: Story) {
    editNumber.current++
    setDirty(true)
    setStory(next)
    setNotice('')
  }

  const save = useCallback(async (action: Action) => {
    if (!story || lock.current) return
    const snapshot = editNumber.current
    lock.current = true
    setBusy(action)
    setError('')
    setNotice('')
    try {
      const payload = action === 'publish' ? readStory(story, true) : story
      id.current ??= crypto.randomUUID()
      const result = await fetch('/api/blog', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: id.current, action, revision: saved?.revision ?? 0, story: payload }),
      })
      const data = await result.json()
      if (!result.ok) throw new Error(data.error ?? 'Try saving again in a minute.')
      if (action === 'delete') {
        setDirty(false)
        setConfirming(false)
        setStory(null)
        router.replace('/blog/studio')
        router.refresh()
        return
      }
      setSaved({ id: id.current, revision: data.revision, story: payload, published: data.publishedAt })
      if (!saved) window.history.replaceState(null, '', '/blog/write?id=' + id.current)
      if (snapshot === editNumber.current) {
        setDirty(false)
        setStory(payload)
      }
      if (action === 'publish') setNotice('Published. Your post is live.')
      if (action === 'unpublish') setNotice('Your post is now private.')
      // Keep the editor mounted across first publication. Refreshing here
      // remounts a new writer at its saved URL and drops preview state.
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Save failed. Try again.')
    } finally {
      lock.current = false
      setBusy(null)
    }
  }, [story, saved, router])

  useEffect(() => {
    if (!dirty || busy || error || confirming) return
    const timer = setTimeout(() => void save('draft'), 2300)
    return () => clearTimeout(timer)
  }, [dirty, busy, error, confirming, save])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (!story) return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:py-16">
      <Link href="/blog/studio" className="text-ns-muted hover:text-ns-text">← My posts</Link>
      <h1 className="mt-9 font-display text-4xl text-ns-text sm:text-5xl">What are you writing?</h1>
      <p className="mt-3 text-lg text-ns-muted">Pick a starting structure. You can change every heading, film and cover.</p>
      <div className="mt-9 grid gap-5 sm:grid-cols-2">
        {formatKeys.map(key => (
          <button key={key} onClick={() => { setStory(newStory(key)); window.scrollTo(0, 0) }}
            className="group rounded-2xl bg-ns-surface p-3 text-left transition-colors hover:bg-ns-surface-2">
            <CoverImage cover={formats[key].cover} />
            <span className="mx-2 mb-3 mt-4 flex items-center justify-between gap-3 font-display text-2xl text-ns-text">{formats[key].name}
              <span aria-hidden="true" className="text-ns-secondary-readable">↗</span>
            </span>
            <span className="mx-2 mb-3 block text-ns-muted">{formats[key].summary}</span>
          </button>
        ))}
      </div>
    </div>
  )

  const post = story
  function patch(index: number, changes: Partial<Section>) {
    change({ ...post, sections: post.sections.map((s, i) => i === index ? { ...s, ...changes } : s) })
  }
  function move(index: number, direction: number) {
    const other = index + direction
    const rows = post.sections.slice()
    ;[rows[index], rows[other]] = [rows[other], rows[index]]
    const ids = keys.slice()
    ;[ids[index], ids[other]] = [ids[other], ids[index]]
    setKeys(ids)
    change({ ...post, sections: rows })
  }
  function remove(index: number) {
    const item = post.sections[index]
    if ((item.body || item.film) && !window.confirm('Remove this section and its contents?')) return
    setKeys(keys.filter((_, i) => i !== index))
    change({ ...post, sections: post.sections.filter((_, i) => i !== index) })
  }
  const count = wordCount(story)
  const live = saved?.published
  return (
    <div className="mx-auto max-w-5xl px-4 pb-24 pt-8 text-ns-text sm:px-8">
      <header className="sticky top-24 z-20 mb-8 flex flex-wrap items-center justify-between gap-2 border-b border-ns-border bg-ns-bg py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3">
          <Link className="py-2 text-sm text-ns-muted hover:text-ns-text" href="/blog/studio"
            onClick={e => { if (dirty && !window.confirm('Leave without saving the latest edits?')) e.preventDefault() }}>← My posts</Link>
          <p role="status" className="text-sm text-ns-muted">{busy ? 'Saving…' : dirty ? 'Unsaved edits' : saved ? 'Saved' : 'New draft'} · {count} words</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => {
            setPreview(!preview); setConfirming(false); window.scrollTo(0, 0)
          }}>{preview ? 'Edit' : 'Preview'}</Button>
          <Button size="sm" variant="outline" disabled={Boolean(busy) || (!dirty && Boolean(saved))}
            onClick={() => void save('draft')}>Save draft</Button>
          <Button size="sm" disabled={Boolean(busy)} onClick={() => {
            if (preview) void save('publish')
            else { setPreview(true); setConfirming(false); window.scrollTo(0, 0) }
          }}>{preview ? live ? 'Publish changes' : 'Publish now' : 'Review post'}</Button>
        </div>
        {error && <p className="w-full text-sm text-ns-danger" role="alert">{error}</p>}
        {notice && <p role="status" className="w-full text-sm text-ns-success">{notice}</p>}
      </header>
      {live && <p className="mb-6 text-center text-sm text-ns-muted">
        <Link className="text-ns-secondary-readable underline" href={`/blog/${saved.id}`}>View public post ↗</Link> · Edits stay private until you publish again.
      </p>}
      {preview ? (
        <>
          <p className="mx-auto mb-10 max-w-2xl rounded-xl bg-ns-surface px-5 py-4 text-ns-muted">Preview · Publishing shares this post publicly as @{username}. Check the title, introduction and visible sections for spoilers.</p>
          <Reading story={post} username={username} />
        </>
      ) : (
        <fieldset disabled={Boolean(busy && busy !== 'draft')} className="mx-auto min-w-0 max-w-3xl space-y-7 [&_input]:scroll-mt-64 [&_textarea]:scroll-mt-64">
          <legend className="mb-3 text-sm font-semibold text-ns-secondary-readable">{formats[story.format].name} · Writing as @{username}</legend>
          <h1 className="sr-only">Edit your post</h1>
          <label className="block">
            <span className="sr-only">Post title</span>
            <textarea rows={2} maxLength={120} value={story.title} placeholder="Give your post a title" onChange={e => change({ ...post, title: e.target.value })}
              className="block w-full resize-y bg-transparent font-display text-4xl leading-tight text-ns-text placeholder:text-ns-subtle sm:text-5xl" />
          </label>
          <label className="block text-sm font-semibold">Spoiler-free introduction
            <textarea className={input + ' mt-2 font-normal'} rows={3} maxLength={280} value={story.intro} placeholder="What will readers take away?" onChange={e => change({ ...post, intro: e.target.value })} />
            <span className="block text-right text-sm font-normal text-ns-muted">{story.intro.length} / 280</span>
          </label>
          <div role="group" aria-label="Cover art">
            <h2 className="font-heading text-lg font-bold">Cover art</h2>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {coverKeys.map(cover => (
                <button type="button" key={cover} className="relative aspect-video overflow-hidden rounded-xl ring-offset-2 ring-offset-ns-bg aria-pressed:ring-2 aria-pressed:ring-ns-secondary"
                  aria-pressed={post.cover === cover} onClick={() => change({ ...post, cover })}>
                  <Image alt={covers[cover]} fill className="object-cover" unoptimized src={`/journal/${cover}.webp`} />
                  {post.cover === cover && <span aria-hidden="true" className="absolute right-2 top-2 rounded-full bg-ns-secondary px-2 py-1 text-sm text-ns-secondary-foreground">✓</span>}
                </button>
              ))}
            </div>
          </div>
          {story.sections.map((s, i) => (
            <section key={keys[i]} className="rounded-2xl border border-ns-border bg-ns-surface p-4 sm:p-6" aria-label={'Section ' + (i + 1)}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
                <span className="font-semibold text-ns-muted">{post.format === 'list' ? 'Pick' : 'Section'} {i + 1}</span>
                <div className="flex">
                  <button className={tool} disabled={!i} aria-label="Move section up" onClick={() => move(i, -1)}>↑</button>
                  <button className={tool} disabled={i === post.sections.length - 1} aria-label="Move section down" onClick={() => move(i, 1)}>↓</button>
                  {post.sections.length > 1 && <button className={tool} onClick={() => remove(i)}>Remove</button>}
                </div>
              </div>
              <input aria-label="Section heading" placeholder="Heading (optional)" maxLength={120} value={s.heading}
                onChange={e => patch(i, { heading: e.target.value })} className="min-h-12 w-full bg-transparent font-heading text-2xl font-bold placeholder:text-ns-subtle" />
              <textarea aria-label="Section text" placeholder="Start writing. Leave a blank line between paragraphs." rows={7} maxLength={8000} value={s.body}
                className="mt-2 min-h-40 w-full resize-y bg-transparent text-lg leading-relaxed placeholder:text-ns-subtle"
                onChange={e => patch(i, { body: e.target.value })} />
              <div className="mt-3 flex flex-wrap items-start justify-between gap-x-5 border-t border-ns-border pt-3 text-sm">
                <FilmPicker film={s.film} change={film => patch(i, { film })} />
                <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
                  <input type="checkbox" className="h-5 w-5 accent-ns-secondary" checked={s.spoiler} onChange={e => patch(i, { spoiler: e.target.checked })} />Hide this section as a spoiler
                </label>
              </div>
            </section>
          ))}
          {post.sections.length < 20 && <Button variant="outline" className="w-full" onClick={() => {
            setKeys([...keys.slice(0, post.sections.length), nextKey.current++])
            change({ ...post, sections: [...post.sections, section()] })
          }}>+ Add section</Button>}
          {saved && <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-ns-border pt-5">
            {live && <Button variant="outline" disabled={Boolean(busy)} onClick={() => void save('unpublish')}>Unpublish</Button>}
            {confirming ? (
              <>
                <p>Delete the draft{live ? ' and published post' : ''} permanently?</p>
                <Button variant="danger" disabled={Boolean(busy)} onClick={() => void save('delete')}>Delete permanently</Button>
                <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
              </>
            ) : <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setConfirming(true)}>Delete post</Button>}
          </div>}
        </fieldset>
      )}
    </div>
  )
}
