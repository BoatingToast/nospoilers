'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useReportWebVitals } from 'next/web-vitals'
import { flushUsage, trackUsage } from '@/lib/usage-client'
import { movieIdFromPath } from '@/lib/usage-events'

type Metric = Parameters<Parameters<typeof useReportWebVitals>[0]>[0]

// A stable reference, so metrics are not reported twice.
function reportVital(metric: Metric) {
  if (!['LCP', 'INP', 'CLS', 'TTFB', 'FCP'].includes(metric.name)) return
  trackUsage('web_vital', {
    // CLS is a small unitless score; keep three decimals.
    value: metric.name === 'CLS' ? Math.round(metric.value * 1000) / 1000 : Math.round(metric.value),
    properties: { metric: metric.name, rating: 'rating' in metric ? String(metric.rating) : '' },
  })
}

function scrollDepth() {
  const height = document.documentElement.scrollHeight
  return height <= 0 ? 0 : Math.min(100, Math.round(((window.scrollY + window.innerHeight) / height) * 100))
}

/** Records page views, reading time, title clicks, outbound clicks, and errors. */
export default function UsageTracker() {
  const pathname = usePathname()
  useReportWebVitals(reportVital)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    trackUsage('page_view', {
      path: pathname,
      properties: { source: params.get('utm_source') ?? '', campaign: params.get('utm_campaign') ?? '' },
    })

    // Only time with the tab visible counts as reading time.
    let visibleSince = document.visibilityState === 'visible' ? performance.now() : null
    let visibleMs = 0
    let scroll = scrollDepth()
    let reported = false
    const onScroll = () => { scroll = Math.max(scroll, scrollDepth()) }
    const settle = () => {
      if (visibleSince !== null) visibleMs += performance.now() - visibleSince
      visibleSince = null
    }
    const leave = () => {
      settle()
      if (reported || visibleMs < 1000) return
      reported = true
      trackUsage('page_leave', { path: pathname, value: Math.round(visibleMs / 1000), properties: { scroll } })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') visibleSince = performance.now()
      else { settle(); flushUsage() }
    }
    const onPageHide = () => { leave(); flushUsage() }

    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      leave()
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [pathname])

  useEffect(() => {
    // One listener covers every poster and card, including ones added later.
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!link || !/^https?:$/.test(link.protocol)) return
      if (link.host !== window.location.host) {
        if (!link.dataset.usageProvider) trackUsage('outbound_click', { properties: { host: link.hostname } })
        return
      }
      const tmdbId = movieIdFromPath(link.pathname)
      if (tmdbId) trackUsage('title_click', { tmdbId, properties: { surface: window.location.pathname } })
    }
    // The error's type only. Messages can contain what someone typed.
    const onError = (event: ErrorEvent) =>
      trackUsage('client_error', { properties: { error: event.error instanceof Error ? event.error.name : 'Error' } })
    const onRejection = (event: PromiseRejectionEvent) =>
      trackUsage('client_error', { properties: { error: event.reason instanceof Error ? event.reason.name : 'UnhandledRejection' } })

    document.addEventListener('click', onClick, { capture: true })
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      document.removeEventListener('click', onClick, { capture: true })
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [])

  return null
}
