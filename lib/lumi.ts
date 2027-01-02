// Only these labels and their direction can be persisted. Never store raw chat.
export const tastes = {
  action: 28, adventure: 12, animation: 16, comedy: 35, crime: 80,
  documentary: 99, drama: 18, family: 10751, fantasy: 14, history: 36,
  horror: 27, music: 10402, mystery: 9648, romance: 10749, 'sci-fi': 878,
  thriller: 53, war: 10752, western: 37,
  'fast pacing': 'momentum', 'big worlds': 'spectacle', 'rich atmosphere': 'atmosphere',
  'big ideas': 'ideas', 'character focus': 'relationships', suspense: 'tension',
  intensity: 'intensity', humor: 'humor', realism: 'grounding', 'orchestral scores': 'score',
} as const

const aliases: Record<string, RegExp> = {
  'fast pacing': /\b(fast(?:[- ]paced)?|brisk|quick|faster|gets? going|starts? fast|kicks? in|too slow|slow[- ]burn|slow pacing|slow films?|slow movies?)\b/i,
  'big worlds': /\b(scale|spectacle|huge worlds?|epic|big worlds?|world[- ]?building)\b/i,
  'orchestral scores': /\b(soundtracks?|orchestral scores?|film scores?|scores?)\b/i,
  'rich atmosphere': /\b(atmospheric|atmosphere|moody|dreamy)\b/i,
  'big ideas': /\b(thoughtful|thought[- ]provoking|cerebral|complex)\b/i,
  'character focus': /\b(character[- ]driven|characters?|relationships?)\b/i,
  'sci-fi': /\b(sci[ -]?fi|science fiction|space)\b/i,
  comedy: /\b(comed(?:y|ies)|funny|laughs?)\b/i,
  romance: /\b(romantic|romance|date night)\b/i,
  horror: /\b(horror|scary|scarier)\b/i,
  intensity: /\b(intense|intensity|dark|heavy|serious|lighter|lighthearted|light|cozy|gentle|relaxing)\b/i,
  humor: /\b(humou?r|witty|funnier|too serious|lighter|lighthearted)\b/i,
  suspense: /\b(suspense|tense|tension)\b/i,
  animation: /\b(animated|animation|anime)\b/i,
  documentary: /\bdocumentar(?:y|ies)\b/i,
}

export function validTaste(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(tastes, value.replace(/^-/, ''))
}

export function mergeTastes(previous: string[], changes: string[]) {
  const result = new Map<string, string>()
  for (const key of [...previous, ...changes]) {
    if (validTaste(key)) result.set(key.replace(/^-/, ''), key)
  }
  return [...result.values()]
}

export function label(key: string) {
  return key.startsWith('-') ? 'Less ' + key.slice(1) : 'More ' + key
}

export function extractTastes(text: string) {
  const changes: string[] = []
  for (const clause of text.toLowerCase().split(/[,.;!?]|\b(?:but|instead|and i|except)\b/)) {
    for (const name of Object.keys(tastes)) {
      const match = (aliases[name] ?? new RegExp('\\b' + name + 's?\\b')).exec(clause)
      if (!match) continue
      const before = clause.slice(0, match.index)
      const negative = /\b(no|avoid|hate|dislike|skip|less|without|not|don’t like|don't like|too|nothing|can't stand)\b/.test(before)
      const inverse = name !== 'humor' && /^(lighter|lighthearted|light|cozy|gentle|relaxing|slow)/.test(match[0])
      const correction = /^(too slow|too serious)$/.test(match[0])
      changes.push((!correction && negative !== inverse ? '-' : '') + name)
    }
  }
  return mergeTastes([], changes)
}

export type Brief = { tastes: string[]; limit?: number; watchlist?: boolean; count?: number }

export function refine(previous: Brief, text: string): Brief {
  const next = /^(start over|reset|new search|pick for tonight|use my ratings)/i.test(text)
    ? { tastes: [] } : { ...previous }
  const duration = text.toLowerCase().replace(/\b(an?|one|two|three)\s+hours?\b/g,
    (_, n) => ({ two: '2', three: '3' }[String(n)] ?? '1') + ' hours')
  const time = duration.match(/(under|within|less than|max|at most|up to|only have)\s*(\d+)\s*(h|m|$)/)
  if (/under (?:an? )?hour and a half/i.test(text)) next.limit = 90
  else if (time) {
    const minutes = Number(time[2]) * (time[3] === 'h' ? 60 : 1)
    next.limit = minutes + (/under|less than/.test(time[1]) ? 0 : 1)
  } else if (/no (time|runtime) limit|any (length|runtime)/i.test(text)) delete next.limit
  else if (/\b(short|shorter)\b/i.test(text)) next.limit = Math.min(next.limit && /shorter/i.test(text) ? next.limit - 10 : 101, next.limit ?? Infinity)
  if (/watch\s?list/i.test(text)) next.watchlist = !/outside|beyond|ignore|off my|not (?:on|from)|skip my/i.test(text)
  if (/double|two (movies|films|picks)/i.test(text)) next.count = 2
  if (/\b(three|3) (movies|films|picks|options)/i.test(text)) next.count = 3
  if (/just one|single pick/i.test(text)) next.count = 1
  const changes = extractTastes(text)
  if (/instead|actually|switch to/i.test(text) && changes.some(k => typeof tastes[k as keyof typeof tastes] === 'number')) {
    next.tastes = next.tastes.filter(k => k.startsWith('-') || typeof tastes[k as keyof typeof tastes] !== 'number')
  }
  next.tastes = mergeTastes(next.tastes, changes)
  return next
}

export function describe(brief: Brief) {
  return [
    brief.limit && 'Under ' + brief.limit + ' min',
    ...brief.tastes.map(label),
  ].filter(Boolean).join(' · ')
}

export function cleanBrief(value: unknown): Brief {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Brief>
  const { limit, count } = raw
  return {
    tastes: Array.isArray(raw.tastes) ? mergeTastes([], raw.tastes.slice(0, 60)) : [],
    limit: typeof limit === 'number' && Number.isInteger(limit) && limit > 0 && limit <= 1441 ? limit : undefined,
    count: count === 1 || count === 2 || count === 3 ? count : undefined,
    watchlist: raw.watchlist === true ? true : raw.watchlist === false ? false : undefined,
  }
}

/** Hard constraints apply to this search. Saved tastes are soft and reversible. */
export function fitsBrief(brief: Brief, genres: number[], runtime: number | null) {
  if (brief.limit && (!runtime || runtime >= brief.limit)) return false
  let requested = false
  let matches = false
  for (const key of brief.tastes) {
    const genre = tastes[key.replace(/^-/, '') as keyof typeof tastes]
    if (typeof genre !== 'number') continue
    if (key.startsWith('-')) {
      if (genres.includes(genre)) return false
    } else {
      requested = true
      if (genres.includes(genre)) matches = true
    }
  }
  return !requested || matches
}

// Round robin before applying the metadata request budget, so large sources
// cannot exhaust the shortlist and crowd out personal or lesser-known titles.
export function mixCandidates(pools: number[][], blocked: Set<number>, limit: number) {
  const result = new Set<number>()
  for (let i = 0; result.size < limit && pools.some(pool => i < pool.length); i++) {
    for (const pool of pools) {
      const id = pool[i]
      if (id && !blocked.has(id)) result.add(id)
      if (result.size === limit) break
    }
  }
  return [...result]
}

export function radarLabel(brief: Brief) {
  return [brief.watchlist ? 'Watchlist' : 'Discover', describe(brief)].filter(Boolean).join(' · ')
}

export function freshMatches<T extends { id: number }>(previous: number[], films: T[]) {
  const seen = new Set(previous)
  const fresh: T[] = []
  for (const film of films) {
    if (seen.has(film.id)) continue
    fresh.push(film)
    seen.add(film.id)
    if (fresh.length === 3) break
  }
  return { fresh, seen: [...seen].slice(-350) }
}

export function genreKeys() {
  return Object.keys(tastes).filter(key => typeof tastes[key as keyof typeof tastes] === 'number')
}

/** Capture only this turn, never inferred memory, model output or prior turns. */
export function researchKeys(text: string) {
  if (!text || /^(?:find a movie:|rate |save |add |mark |remove |set |search for|show my|my stats|my ratings)/i.test(text)) return []
  if (/\b(mark |create |collection|search for|more like |similar to |add |save |movie named|movie called|notifications|ratings|taste memory)\b/i.test(text)) return []
  const brief = refine({ tastes: [] }, text)
  const keys = new Set<string>()
  const genres = brief.tastes.filter(key => genreKeys().includes(key))
  for (const genre of genres) keys.add('want:' + genre)
  if (brief.limit && brief.limit <= 121) {
    keys.add(brief.limit <= 91 ? 'under-90' : 'under-120')
    for (const genre of genres) keys.add('short:' + genre)
  }
  if (brief.watchlist) keys.add('queue')
  if (/\b(?:standalone|original story|original screenplay|no sequels?|no remakes?|not a franchise)\b/i.test(text)) keys.add('original')
  if (/\b(?:practical effects|practical stunts|shot on film)\b/i.test(text)) keys.add('practical')
  if (/\b(?:subtitles? (?:are )?(?:fine|ok|okay|welcome)|open to subtitles|foreign[- ]language)\b/i.test(text)) keys.add('subtitles')
  if (/\b(?:no subtitles|dubbed only|without subtitles)\b/i.test(text)) keys.add('audio')
  if (/\b(?:for the whole family|with (?:my |the )?kids|family night|family[- ]friendly)\b/i.test(text)) keys.add('family-night')
  if (/\b(?:date night|with my partner|with my spouse)\b/i.test(text)) keys.add('date-night')
  if (brief.count === 2) keys.add('pair')
  for (const [taste, key] of Object.entries({
    'fast pacing': 'faster', '-horror': 'avoid-horror', '-intensity': 'avoid-intensity',
    'big worlds': 'big-worlds', 'character focus': 'character-focus',
  })) if (brief.tastes.includes(taste)) keys.add(key)
  if (/\b(lighter|lighthearted|too serious|gentle|cozy)\b/i.test(text)) keys.add('lighter')
  return [...keys]
}
