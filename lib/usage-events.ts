/** The contract for first-party usage events. Shared by the browser and the API. */
export const USAGE_EVENTS = [
  'page_view',
  'page_leave',
  'title_click',
  'search',
  'trailer_play',
  'providers_open',
  'provider_click',
  'outbound_click',
  'web_vital',
  'client_error',
] as const
export type UsageEventName = (typeof USAGE_EVENTS)[number]

export const USAGE_RETENTION_DAYS = 180
export const MAX_EVENTS_PER_REQUEST = 25
export const MAX_USAGE_BODY_BYTES = 32_768

/** Text properties each event may carry. Anything else is dropped. */
const TEXT_PROPERTIES: Record<UsageEventName, readonly string[]> = {
  page_view: ['campaign', 'source'],
  page_leave: [],
  title_click: ['surface'],
  search: ['query', 'surface'],
  trailer_play: ['kind'],
  providers_open: [],
  provider_click: ['provider'],
  outbound_click: ['host'],
  web_vital: ['metric', 'rating'],
  client_error: ['error'],
}
const NUMBER_PROPERTIES: Partial<Record<UsageEventName, readonly string[]>> = {
  page_leave: ['scroll'],
  title_click: ['position'],
}

export interface UsageEventInput {
  name: UsageEventName
  route: string
  tmdbId: number | null
  value: number | null
  properties: Record<string, string | number>
}

const DYNAMIC_ROUTES: Array<[RegExp, string]> = [
  [/^\/movie\/[^/]+$/, '/movie/[id]'],
  [/^\/actor\/[^/]+$/, '/actor/[id]'],
  [/^\/profile\/[^/]+$/, '/profile/[username]'],
  [/^\/compatibility\/[^/]+$/, '/compatibility/[username]'],
  [/^\/movie-night\/[^/]+$/, '/movie-night/[code]'],
  [/^\/audience\/[^/]+$/, '/audience/[code]'],
  [/^\/theater\/(?!new$|preview$)[^/]+$/, '/theater/[id]'],
  [/^\/collections\/(?!new$|search$|trending$)[^/]+$/, '/collections/[id]'],
  [/^\/collections\/[^/]+\/analytics$/, '/collections/[id]/analytics'],
  [/^\/creator\/audience\/(?!new$)[^/]+$/, '/creator/audience/[id]'],
  [/^\/creator\/labs\/[^/]+$/, '/creator/labs/[id]'],
]

/** Collapse a path to its route, so usernames and invite codes are never stored. */
export function routeTemplate(pathname: string): string {
  const path = (pathname.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/')
  for (const [pattern, template] of DYNAMIC_ROUTES) if (pattern.test(path)) return template
  return /^\/[a-z0-9\-/]{0,79}$/.test(path) ? path : '/other'
}

export function movieIdFromPath(pathname: string): number | null {
  const match = /^\/movie\/(\d{1,9})(?:$|[/?#])/.exec(pathname)
  return match ? Number(match[1]) : null
}

/** Null when a query looks like contact details instead of a title or a name. */
export function cleanSearchQuery(value: string): string | null {
  const query = value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 80)
  if (query.length < 2) return null
  if (/@|https?:|www\./.test(query) || query.replace(/\D/g, '').length >= 7) return null
  return query
}

function finite(value: unknown, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(value, max)
    : null
}

export function parseUsageEvent(input: unknown): UsageEventInput | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  const name = USAGE_EVENTS.find(event => event === raw.name)
  if (!name || typeof raw.path !== 'string' || !raw.path.startsWith('/')) return null
  const route = routeTemplate(raw.path.slice(0, 300))
  if (route.startsWith('/admin')) return null

  const source = raw.properties && typeof raw.properties === 'object'
    ? raw.properties as Record<string, unknown>
    : {}
  const properties: Record<string, string | number> = {}
  for (const key of TEXT_PROPERTIES[name]) {
    const value = source[key]
    if (typeof value === 'string' && value.trim()) properties[key] = value.trim().slice(0, 80)
  }
  for (const key of NUMBER_PROPERTIES[name] ?? []) {
    const value = finite(source[key], 1_000)
    if (value !== null) properties[key] = Math.round(value)
  }
  if (name === 'search') {
    const query = cleanSearchQuery(String(properties.query ?? ''))
    if (!query) return null
    properties.query = query
  }
  if (typeof properties.surface === 'string') properties.surface = routeTemplate(properties.surface)

  const explicitId = typeof raw.tmdbId === 'number' && Number.isInteger(raw.tmdbId)
    && raw.tmdbId > 0 && raw.tmdbId < 1_000_000_000 ? raw.tmdbId : null
  return {
    name,
    route,
    tmdbId: explicitId ?? movieIdFromPath(raw.path),
    // Dwell seconds, result counts, or a vital's milliseconds, by event.
    value: finite(raw.value, name === 'page_leave' ? 3_600 : 1_000_000),
    properties,
  }
}

export function parseVisitId(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value) ? value : null
}

export function isBot(userAgent: string): boolean {
  return !userAgent
    || /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|monitor|curl|wget|python/i.test(userAgent)
}

export function describeClient(userAgent: string): { device: string; browser: string } {
  const device = /ipad|tablet|android(?!.*mobile)/i.test(userAgent)
    ? 'tablet'
    : /mobi|iphone|android/i.test(userAgent) ? 'mobile' : 'desktop'
  const browser = /edg/i.test(userAgent) ? 'Edge'
    : /opr|opera/i.test(userAgent) ? 'Opera'
      : /firefox|fxios/i.test(userAgent) ? 'Firefox'
        : /chrome|crios/i.test(userAgent) ? 'Chrome'
          : /safari/i.test(userAgent) ? 'Safari' : 'Other'
  return { device, browser }
}

/** The referring site's host only. Full URLs can carry personal data. */
export function referrerHost(value: unknown, ownHost: string | null): string | null {
  if (typeof value !== 'string' || !value) return null
  try {
    const host = new URL(value).hostname.replace(/^www\./, '').slice(0, 100)
    return host && host !== ownHost?.split(':')[0].replace(/^www\./, '') ? host : null
  } catch {
    return null
  }
}
