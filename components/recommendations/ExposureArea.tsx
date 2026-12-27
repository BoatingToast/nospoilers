'use client'

import { useEffect, useRef } from 'react'

const VISIBLE_MS = 1_000
const queued = { seen: new Set<string>(), opened: new Set<string>() }
/** Already reported on this page load, so scrolling back sends nothing new. */
const reported = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined

function flush() {
  clearTimeout(timer)
  timer = undefined
  const seen = [...queued.seen].slice(0, 60)
  const opened = [...queued.opened].slice(0, 60)
  if (seen.length + opened.length === 0) return
  seen.forEach(id => queued.seen.delete(id))
  opened.forEach(id => queued.opened.delete(id))
  // keepalive lets the last batch finish while the page unloads.
  fetch('/api/recommendations/seen', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seen, opened }), keepalive: true,
  }).catch(() => undefined)
}

function report(kind: 'seen' | 'opened', id: string) {
  if (reported.has(`${kind}:${id}`)) return
  reported.add(`${kind}:${id}`)
  queued[kind].add(id)
  if (kind === 'opened' || queued.seen.size >= 40) flush()
  else timer ??= setTimeout(flush, 4_000)
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', flush)

/**
 * Notes when a recommendation has been at least half visible for a second, and
 * when its film page is opened. Without an ID it renders its children only.
 */
export default function ExposureArea({ id, className, children }: {
  id: string | undefined
  className?: string
  children: React.ReactNode
}) {
  const area = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = area.current
    if (!id || !element || typeof IntersectionObserver === 'undefined') return
    let wait: ReturnType<typeof setTimeout> | undefined
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(wait)
      if (entry.isIntersecting) wait = setTimeout(() => { report('seen', id); observer.disconnect() }, VISIBLE_MS)
    }, { threshold: 0.5 })
    observer.observe(element)
    return () => { clearTimeout(wait); observer.disconnect() }
  }, [id])

  return (
    <div
      ref={area}
      className={className}
      onClickCapture={event => {
        const link = event.target instanceof Element ? event.target.closest('a[href^="/movie/"]') : null
        if (id && link) report('opened', id)
      }}
    >
      {children}
    </div>
  )
}
