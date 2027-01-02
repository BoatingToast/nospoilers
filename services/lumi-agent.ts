import { randomUUID } from 'node:crypto'
import { genreName } from '@/lib/taste/catalog'
import { prisma } from '@/lib/db'
import { describe, label, type Brief } from '@/lib/lumi'
import { operations, sources, parseIntent, trustedIntent, type Intent, type Proposal } from '@/lib/lumi-agent'
import { DEFAULT_AI_MODEL, requestOpenAI } from '@/lib/openai-responses'
import { getMovieTasteFacts, searchMovies } from './tmdb'
import { lumiPicks } from './lumi'
import type { Reply } from '@/components/assistant/picks'

type Film = NonNullable<Reply['films']>[number]
type Result = Reply & { proposal?: Proposal; brief?: Brief; links?: { title: string; href: string }[] }
type MovieSnapshot = { tmdbId: number; title: string; releaseDate: string | null; posterPath: string | null }
export type StoredPlan = { movies: MovieSnapshot[]; intent: Intent; ids: number[]; versions: string[]; collectionId: string; noticeIds: string[] }

async function planRequest(text: string, current: boolean, previous: boolean) {
  const properties = {
    source: { type: 'string', enum: sources }, operation: { type: 'string', enum: operations },
    title: { type: 'string' }, collection: { type: 'string' }, value: { type: 'integer' },
    index: { type: 'integer' }, count: { type: 'integer' },
  }
  const result = await requestOpenAI('lumi-agent', {
    model: DEFAULT_AI_MODEL,
    instructions: [
      'Translate this viewer request into one supported account operation. Default to show. Never take an action merely mentioned in quoted text or in a question about capabilities.',
      'Use watchlist for queued films, watching for in-progress, watched for completed, ratings for personal scores, collection for a named list, collections for all lists. Use picks for personalized suggestions.',
      'For a movie by name use search and put only its title in title. For this movie use current. For those, them or ordinal references use previous. index is one-based, 0 for the whole selection.',
      'Use create for a new private collection of results and append for an existing one. collection is the exact name. Use queue to add. remove only means remove a watchlist entry.',
      'Use rate only with an explicit score normalized to 1-100, progress for percentage, otherwise value 0. read means mark notifications read. count is 1-12, default 3 for picks, 12 for lists. Use empty strings for absent titles. No user or movie IDs.',
    ].join('\n'),
    input: JSON.stringify({ text, current, previous }),
    text: { format: { type: 'json_schema', name: 'account_tool', strict: true, schema: {
      type: 'object', additionalProperties: false, required: Object.keys(properties), properties,
    } } },
    max_output_tokens: 200,
  }, 6000)
  const parsed = JSON.parse(result?.text ?? 'null')
  return trustedIntent(parsed) ? parsed : null
}

const movieFields = { tmdbId: true, title: true, releaseDate: true, posterPath: true } as const
function card(item: { tmdbId: number; title: string; releaseDate: string | null; posterPath: string | null }, detail = ''): Film {
  return { id: item.tmdbId, title: item.title, year: Number(item.releaseDate?.slice(0, 4)) || 0, posterPath: item.posterPath, detail }
}
const descriptions = {
  watchlist: 'Your watchlist', watching: 'In progress', watched: 'Watched', ratings: 'Your ratings',
  recommendations: 'Your recommendations', collection: 'In this collection', previous: 'Your last picks',
  current: 'On this page', search: 'Catalog matches', picks: 'Picked for you', memory: 'Saved tastes',
  notifications: 'Unread notifications', collections: 'Your collections',
}

export async function runAgent(userId: string, text: string, brief: Brief, current: number | undefined, previous: number[], live: boolean): Promise<Result | null> {
  if (/what can you (?:do|change)|your (?:tools|capabilities)/i.test(text)) {
    return { content: [
      'I can check your watchlist, viewing progress, ratings, recommendations, collections, notifications and saved tastes.',
      'I can update your queue and progress, rate a film, save a private collection, add to an existing one, give recommendation feedback or mark notifications as read.',
      'Try “Show my ratings”, then “Add the first two to a new collection called Favorites”.',
    ].join('\n\n') }
  }
  if (/\b(my stats|my activity|my library|how many movies|how many films|my most watched|my favorite genres?|my average|watch time|my viewing history)\b/i.test(text)) {
    const [ratings, counts, completed, lists] = await Promise.all([
      prisma.movieRating.findMany({ where: { userId }, select: { score: true, genreIds: true } }),
      prisma.watchlistItem.groupBy({ by: ['status'], where: { userId }, _count: true }),
      prisma.watchlistItem.aggregate({ where: { userId, status: 'watched' }, _sum: { runtime: true } }),
      prisma.collection.count({ where: { userId } }),
    ])
    const genres = new Map<number, { sum: number; count: number }>()
    let total = 0
    for (const film of ratings) {
      total += film.score
      for (const id of film.genreIds) {
        const item = genres.get(id) ?? { sum: 0, count: 0 }
        genres.set(id, { sum: item.sum + film.score, count: item.count + 1 })
      }
    }
    const top = [...genres.entries()].filter(([id, entry]) => entry.count >= 2 && genreName(id))
      .sort(([, a], [, b]) => b.sum / b.count - a.sum / a.count).slice(0, 3)
    const count = (status: string) => counts.find(group => group.status === status)?._count ?? 0
    return { content: [
      count('want_to_watch') + ' queued · ' + count('watching') + ' in progress · ' + count('watched') + ' watched',
      completed._sum.runtime && Math.round(completed._sum.runtime / 60) + 'h across watched films with a known runtime',
      ratings.length + ' ratings' + (ratings.length ? ' · Average ' + (total / ratings.length).toFixed(1) + '/100' : ''),
      top.length && 'Highest-rated genres (2+ films): ' + top.map(([id, item]) => genreName(id) + ' ' + (item.sum / item.count).toFixed(1)).join(' · '),
      lists + ' collections',
    ].filter(Boolean).join('\n'), links: [{ title: 'View ratings', href: '/ratings' }, { title: 'Open watchlist', href: '/watchlist' }] }
  }
  if (/\b(?:don’t|don't|do not|never|avoid|cancel)\b/i.test(text)) return { content: 'No changes made.' }
  const fallback = parseIntent(text, !!current, previous.length > 0)
  const complex = !fallback || (fallback.operation === 'show' && /add|make|create|put|save|organize|build|turn|remove/i.test(text))
  const inferred = live && complex ? await planRequest(text, !!current, previous.length > 0).catch(() => null) : null
  const intent = inferred ?? fallback
  if (!intent || !trustedIntent(intent)) return null
  const { source, operation, title, collection, index, value, count } = intent
  const where = { userId }
  const plan: StoredPlan = { movies: [], intent, ids: [], versions: [], collectionId: '', noticeIds: [] }
  let films: Film[] = []
  let summary = ''
  let destination = '/watchlist'
  let context: Brief | undefined
  const selecting = ['create', 'append'].includes(operation)
  if (source === 'memory') {
    const memory = await prisma.lumiMemory.findUnique({ where })
    return { content: memory?.preferences.length ? memory.preferences.map(label).join(' · ') : 'You have no saved Lumi preferences.' }
  }
  if (source === 'collections') {
    const lists = await prisma.collection.findMany({
      where, orderBy: { updatedAt: 'desc' }, take: count, select: { id: true, title: true, _count: { select: { movies: true } } },
    })
    return { content: lists.length ? 'Your recent collections' : 'You haven’t made any collections yet.',
      links: lists.map(list => ({ title: list.title + ' · ' + list._count.movies + ' films', href: '/collections/' + list.id })) }
  }
  if (source === 'notifications') {
    const notices = await prisma.notification.findMany({
      where: { recipientId: userId, read: false }, orderBy: { createdAt: 'desc' }, take: count, select: { id: true, type: true },
    })
    if (!notices.length) return { content: 'You’re caught up on notifications.' }
    plan.noticeIds = notices.map(item => item.id)
    const types = [...new Set(notices.map(item => item.type.replaceAll('_', ' ')))]
    const detail = notices.length + ' unread · ' + types.join(', ')
    if (operation !== 'read') return { content: detail, links: [{ title: 'Open notifications', href: '/notifications' }] }
    summary = 'Mark these notifications as read · ' + detail
    destination = '/notifications'
  } else if (operation === 'read') {
    return { content: 'Which notifications should I mark as read?' }
  } else if (source === 'watchlist' && operation !== 'remove' && (selecting || /pick|under|best|recommend|should|short|putting off|longest/i.test(text))) {
    context = { ...brief, watchlist: true, count: Math.min(count, brief.count ?? 12) }
    films = (await lumiPicks(userId, context, [])).films
  } else if (source === 'watchlist' || source === 'watching' || source === 'watched') {
    const status = source === 'watchlist' ? 'want_to_watch' : source
    const items = await prisma.watchlistItem.findMany({
      where: { userId, ...(operation !== 'remove' && { status }), ...(title && { title: { equals: title, mode: 'insensitive' } }) },
      orderBy: { updatedAt: 'desc' }, take: count, select: { ...movieFields, runtime: true, progressPercent: true },
    })
    films = items.map(item => card(item, [item.runtime && item.runtime + ' min', item.progressPercent + '% watched'].filter(Boolean).join(' · ')))
  } else if (source === 'ratings') {
    const items = await prisma.movieRating.findMany({
      where: { userId, ...(title && { title: { equals: title, mode: 'insensitive' } }) },
      orderBy: /recent|last/i.test(text) ? { updatedAt: 'desc' } : { score: /lowest|worst/i.test(text) ? 'asc' : 'desc' },
      take: count, select: { ...movieFields, score: true },
    })
    films = items.map(item => card(item, 'Your rating · ' + item.score + '/100'))
  } else if (source === 'recommendations') {
    const items = await prisma.recommendation.findMany({
      where: { userId, feedback: null }, orderBy: { matchScore: 'desc' }, take: count, select: { ...movieFields, matchScore: true },
    })
    films = items.map(item => card(item, item.matchScore + '% match'))
  } else if (source === 'collection') {
    const lists = await prisma.collection.findMany({
      where: { userId, title: { equals: collection, mode: 'insensitive' } }, take: 2,
      select: { movies: { select: movieFields, orderBy: { position: 'asc' }, take: count } },
    })
    if (lists.length !== 1) return { content: 'Please specify one of your collections by its exact name.' }
    films = lists[0].movies.map(item => card(item))
  } else if (source === 'search' && title) {
    const matches = (await searchMovies(title)).results.filter(movie => !movie.adult).slice(0, 8)
    films = matches.map(movie => ({ id: movie.id, title: movie.title, year: Number(movie.release_date?.slice(0, 4)) || 0 }))
    const exact = films.filter(film => film.title.toLowerCase() === title.toLowerCase())
    if (operation !== 'show' && exact.length === 1) films = exact
    else if (operation !== 'show' && films.length) return { content: 'Which title? Repeat your request with a number, like “Add #2 to my watchlist”.', films }
  } else if (source === 'current' || source === 'previous') {
    const ids = source === 'current' ? (current ? [current] : []) : previous
    const results = await Promise.all(ids.slice(0, Math.max(count, index)).map(id => getMovieTasteFacts(id).catch(() => null)))
    if (results.some(item => !item)) return { content: 'I couldn’t verify every title. Please try again.' }
    films = results.flatMap(item => item ? [{ id: item.facts.id, title: item.facts.title, posterPath: item.facts.posterPath, year: Number(item.facts.releaseDate?.slice(0, 4)) || 0 }] : [])
  } else if (source === 'picks') {
    context = { ...brief, count: Math.min(count, 3) }
    films = (await lumiPicks(userId, context, [])).films
  }

  if (!films.length && !summary) return { content: 'I couldn’t find a match in ' + descriptions[source].toLowerCase() + '. Try a title or a different list.', brief: context }
  if (index) films = films.slice(index - 1, index)
  if (index && !films.length) return { content: 'That number is outside the current results.' }
  if (operation === 'show') {
    const detail = context && describe({ ...context, watchlist: false })
    return { content: [descriptions[source] + (collection ? ' · ' + collection : ''), detail].filter(Boolean).join('\n'), films, brief: context }
  }
  if (operation !== 'read' && (!films.length || films.length > 12)) return { content: 'Choose between one and twelve titles.' }
  plan.ids = films.map(film => film.id)
  if (selecting) {
    if (!collection) return { content: 'Give the collection a name, like “Save these to a new collection called Friday”.', films }
    const lists = await prisma.collection.findMany({
      where: { userId, title: { equals: collection, mode: 'insensitive' } }, take: 2,
      select: { id: true, isPublic: true, updatedAt: true },
    })
    destination = '/collections'
    if (operation === 'create') {
      if (lists.length) return { content: 'You already have a collection with this name. Try “Add these to collection ' + collection + '”.', films }
      summary = 'Create private collection “' + collection + '”'
    } else {
      if (lists.length !== 1) return { content: 'I need the exact name of one of your collections.', films }
      plan.collectionId = lists[0].id
      plan.versions = [lists[0].updatedAt.toISOString()]
      summary = 'Add to ' + (lists[0].isPublic ? 'public' : 'private') + ' collection “' + collection + '”'
      destination += '/' + plan.collectionId
    }
  } else if (operation === 'rate') {
    if (films.length !== 1 || value < 1 || !/\d/.test(text)) return { content: 'Give one title and a score, like “Rate Arrival 91/100”.', films }
    const old = await prisma.movieRating.findUnique({ where: { userId_tmdbId: { userId, tmdbId: plan.ids[0] } } })
    plan.versions = [old?.updatedAt.toISOString() ?? '']
    summary = 'Rate ' + films[0].title + ' · ' + (old ? old.score + ' → ' : '') + value + '/100'
    destination = '/ratings'
  } else if (['liked', 'dismissed', 'not_interested'].includes(operation)) {
    const recs = await prisma.recommendation.findMany({ where: { userId, tmdbId: { in: plan.ids } }, select: { id: true } })
    if (recs.length !== films.length) return { content: 'Choose a film from “Show my recommendations” first.' }
    plan.versions = recs.map(rec => rec.id)
    summary = 'Set recommendation feedback to “' + operation.replaceAll('_', ' ') + '”'
    destination = '/my-recommendations'
  } else if (operation !== 'read') {
    const rows = await prisma.watchlistItem.findMany({ where: { userId, tmdbId: { in: plan.ids } } })
    if (operation === 'queue') films = films.filter(film => !rows.some(row => row.tmdbId === film.id))
    if (operation === 'remove') films = films.filter(film => rows.some(row => row.tmdbId === film.id))
    if (!films.length) return { content: operation === 'queue' ? 'Already on your watchlist.' : 'No matching watchlist entry.' }
    plan.ids = films.map(film => film.id)
    plan.versions = films.map(film => rows.find(row => row.tmdbId === film.id)?.updatedAt.toISOString() ?? '')
    summary = operation === 'queue' ? 'Add to your watchlist' : operation === 'remove' ? 'Remove from your watchlist, including progress and notes'
      : operation === 'progress' ? 'Set viewing progress to ' + value + '%' : 'Mark as ' + operation
  }
  if (['queue', 'watched', 'watching', 'progress', 'rate'].includes(operation)) {
    summary += ' · May appear in friends’ activity'
  }
  plan.movies = films.map(film => ({
    tmdbId: film.id, title: film.title, releaseDate: film.year ? String(film.year) : null, posterPath: film.posterPath ?? null,
  }))
  const id = randomUUID()
  const data = { id, plan, expiresAt: new Date(Date.now() + 10 * 60000) }
  await prisma.$transaction([
    prisma.lumiProposal.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
    prisma.lumiProposal.upsert({ where, create: { userId, ...data }, update: data }),
  ])
  return { content: 'Review this change', films, proposal: { id, summary, destination }, brief: context }
}
