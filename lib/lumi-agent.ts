export const sources = [
  'watchlist', 'watching', 'watched', 'ratings', 'recommendations', 'collections',
  'collection', 'memory', 'notifications', 'search', 'current', 'previous', 'picks',
] as const
export const operations = [
  'show', 'queue', 'watching', 'watched', 'progress', 'remove', 'rate',
  'create', 'append', 'liked', 'dismissed', 'not_interested', 'read',
] as const

export type Intent = {
  source: typeof sources[number]
  operation: typeof operations[number]
  title: string
  collection: string
  value: number
  index: number
  count: number
}
export type Proposal = { id: string; summary: string; destination: string }

export function isAccountRequest(text: string) {
  if (/^(?:more like |similar to |find a movie:)/i.test(text)) return false
  if (/\b(my stats|my activity|my library|how many movies|how many films|my most watched|my favorite genres?|my average|watch time|my viewing history)\b/i.test(text)) return true
  return /^(?:please |can you |could you )*(?:rate|score|give|dismiss|like|mark|remove|put|save|set|delete|add|create|search for|look up|find movie|log|i (?:just )?(?:saw|finished|am watching|started watching))\b/i.test(text) ||
    /\b(watch\s?list|my queue|my history|my top|what do you remember|my tastes|my taste memory|ratings?|rated|watched|watching|collections?|notifications?|inbox|recommendations|plot passport|progress|saved tastes?|not interested|what did i rate|what can you do|what can you change|your tools|your capabilities)\b/i.test(text)
}

export function trustedIntent(input: unknown): input is Intent {
  if (!input || typeof input !== 'object') return false
  const plan = input as Intent
  return sources.includes(plan.source) && operations.includes(plan.operation) &&
    typeof plan.title === 'string' && plan.title.length <= 180 &&
    typeof plan.collection === 'string' && plan.collection.length <= 100 &&
    Number.isInteger(plan.index) && plan.index >= 0 && plan.index <= 12 &&
    Number.isInteger(plan.value) && plan.value >= 0 && plan.value <= 100 &&
    Number.isInteger(plan.count) && plan.count >= 1 && plan.count <= 12
}

function cleanName(value = '') {
  return value.trim().replace(/[.!?]+$/, '').replace(/^["“]|["”]$/g, '').trim()
}

// Common requests work even when the live planner is unavailable.
export function parseIntent(text: string, current: boolean, previous: boolean): Intent | null {
  const prompt = text.trim().replace(/^(?:please |can you |could you )+/i, '')
  if (/^(?:don’t|don't|do not|never|avoid|no )/i.test(prompt)) return null
  const list = /\bwatch\s?list\b/i.test(prompt)
  const collection = prompt.match(/\bcollection\s+(?:called |named |titled )?(.+?)$/i)
  const index = prompt.match(/(?:#|\bnumber )([1-9]|1[0-2])\b/i)
  const order = prompt.match(/\b(first|second|third|fourth|fifth)\b/i)?.[1]?.toLowerCase()
  const ordinal = order ? ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(order) + 1 : 0
  const selectionCount = prompt.match(/\b(?:first|top|choose|pick|select|find|best|show|recommend) (one|two|three|four|five|[1-9])\b/i)?.[1]?.toLowerCase()
  const count = selectionCount ? ['one', 'two', 'three', 'four', 'five'].indexOf(selectionCount) + 1 || Number(selectionCount) : 0
  const plan: Intent = {
    source: 'previous', operation: 'show', title: '', collection: cleanName(collection?.[1]),
    value: 0, index: count ? 0 : ordinal || Number(index?.[1] ?? 0), count: count || 12,
  }
  const selection = (!!count && /first/i.test(prompt)) || /\b(these|those|them|both|all of them|the picks|the results|the shortlist|that one)\b/i.test(prompt)
  const rating = prompt.match(/^(?:rate|score|give|i rated)\s+(.+?)\s+(?:a |as )?(\d+(?:\.\d+)?)\s*(?:\/(10|100)|out of (10|100))?[.!]?$/i)
  const progress = prompt.match(/^(?:mark |set |i'm |i’m )?(?:my )?(?:progress (?:on |for )?)?(.+?)\s+(?:to |at |is )?(\d{1,3})\s*%$/i)
  const add = prompt.match(/^(?:add|save|put|move)\s+(.+?)\s+(?:on|to|in|into)\s+(?:(?:my|the|a|an|new|private|existing)\s+)*(watch\s?list|collection)\b/i)
  const remove = prompt.match(/^(?:remove|take|delete)\s+(.+?)\s+(?:from|off) (?:my )?watch\s?list/i)
  const mark = prompt.match(/^(?:mark|set|log)\s+(.+?)\s+(?:as )?(watched|watching|finished)[.!]?$/i)
  const watched = prompt.match(/^i (?:just )?(?:watched|finished|saw|am watching|started watching)\s+(.+?)$/i)
  const feedback = prompt.match(/^(dismiss|like|not interested in)\s+(.+)$/i)
  let target = ''
  if (/notifications|inbox/i.test(prompt)) {
    plan.source = 'notifications'
    if (/mark .*read/i.test(prompt)) plan.operation = 'read'
  } else if (/taste memory|my tastes|saved tastes|what do you remember/i.test(prompt)) {
    plan.source = 'memory'
  } else if (rating) {
    target = rating[1]
    plan.operation = 'rate'
    plan.value = Number(rating[2]) * ((rating[3] ?? rating[4]) === '10' ? 10 : 1)
  } else if (progress) {
    target = progress[1]
    plan.value = Number(progress[2])
    plan.operation = 'progress'
  } else if (mark || watched) {
    target = mark?.[1] ?? watched?.[1] ?? ''
    plan.operation = /watching/i.test(prompt) ? 'watching' : 'watched'
  } else if (remove) {
    target = remove[1]
    plan.operation = 'remove'
  } else if (feedback) {
    target = feedback[2]
    plan.operation = /^like/i.test(prompt) ? 'liked' : /^dismiss/i.test(prompt) ? 'dismissed' : 'not_interested'
  } else if (add && !/watch\s?list/i.test(add[1])) {
    target = add[1]
    plan.operation = /watch\s?list/i.test(add[2]) ? 'queue'
      : /\bnew\b/i.test(prompt) ? 'create' : 'append'
  } else if (/collection/i.test(prompt) && /create|make|save|build|turn|organize|put/i.test(prompt)) {
    plan.operation = 'create'
    plan.source = list ? 'watchlist' : selection ? 'previous' : 'picks'
    plan.count = count || (/\b(two|2)\b/i.test(prompt) ? 2 : 3)
  } else if (/collections?/i.test(prompt)) {
    plan.source = plan.collection ? 'collection' : 'collections'
  } else if (/my (?:top |highest |lowest |recent )*(?:ratings|rated|scores)|what (?:did|have) i rate/i.test(prompt)) {
    plan.source = 'ratings'
    plan.title = cleanName(prompt.match(/what (?:did|have) i rate\s+(.+)/i)?.[1])
  } else if (/my recommendations/i.test(prompt)) {
    plan.source = 'recommendations'
  } else if (/what .*watching|currently watching|in progress/i.test(prompt)) {
    plan.source = 'watching'
  } else if (/my (?:history|watched)|what (?:have|did) i watch/i.test(prompt)) {
    plan.source = 'watched'
  } else if (list && /^(show|list|read|open|what|check|view|my watch)/i.test(prompt) && !/under|short|pick|should|recommend|love|best|longest/i.test(prompt)) {
    plan.source = 'watchlist'
  } else if (/^(?:search for|look up|find movie )/i.test(prompt)) {
    plan.source = 'search'
    plan.title = cleanName(prompt.replace(/^(?:search for|look up|find movie)\s+/i, ''))
  } else if (list && /under|short|pick|should|recommend|love|best|longest|putting off/i.test(prompt)) {
    plan.source = 'watchlist'
    plan.count = count || 3
  } else return null

  if (target) {
    if (/^(?:all|every|everything|my entire|my whole)\b/i.test(target)) return null
    if (/^(?:this|it|this movie|this film)$/i.test(target) && current && (previous === false || !/^it$/i.test(target))) plan.source = 'current'
    else if (selection || ordinal || /^(?:it|this|that|the first one|#\d+|number \d+)$/i.test(target)) {
      plan.source = 'previous'
      if (!previous) return null
    } else {
      plan.title = cleanName(target)
      plan.source = plan.operation === 'remove' ? 'watchlist' : 'search'
      plan.index = 0
    }
    if (!selection && !plan.index && plan.source === 'previous') plan.index = 1
  }
  return plan
}
