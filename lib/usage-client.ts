import {
  MAX_EVENTS_PER_REQUEST, movieIdFromPath, type UsageEventName,
} from '@/lib/usage-events'

interface QueuedEvent {
  name: UsageEventName
  path: string
  tmdbId?: number
  value?: number
  properties?: Record<string, string | number>
}

const VISIT_IDLE_MS = 30 * 60_000
const queue: QueuedEvent[] = []
let timer: ReturnType<typeof setTimeout> | undefined
// Held in memory only: nothing is written to cookies or browser storage.
let visitId = ''
let lastActivity = 0
let referrerSent = false

function currentVisit() {
  const now = Date.now()
  if (!visitId || now - lastActivity > VISIT_IDLE_MS) visitId = crypto.randomUUID()
  lastActivity = now
  return visitId
}

function collectionAllowed() {
  const browser = navigator as Navigator & { globalPrivacyControl?: boolean }
  return !browser.globalPrivacyControl && browser.doNotTrack !== '1'
    && typeof crypto.randomUUID === 'function'
}

export function flushUsage() {
  clearTimeout(timer)
  timer = undefined
  while (queue.length) {
    const events = queue.splice(0, MAX_EVENTS_PER_REQUEST)
    const body = JSON.stringify({
      visitId: currentVisit(),
      referrer: referrerSent ? '' : document.referrer,
      events,
    })
    referrerSent = true
    // keepalive lets the final batch finish while the page unloads.
    fetch('/api/collect', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
    }).catch(() => undefined)
  }
}

/** Queue one usage event. Never throws and never blocks the interface. */
export function trackUsage(
  name: UsageEventName,
  details: Omit<QueuedEvent, 'name' | 'path'> & { path?: string } = {},
) {
  if (typeof window === 'undefined' || !collectionAllowed()) return
  const path = details.path ?? window.location.pathname
  if (path.startsWith('/admin')) return
  queue.push({ ...details, name, path, tmdbId: details.tmdbId ?? movieIdFromPath(path) ?? undefined })
  if (queue.length >= MAX_EVENTS_PER_REQUEST) flushUsage()
  else timer ??= setTimeout(flushUsage, 5_000)
}
