import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { describe, extractTastes, mergeTastes, refine, tastes, validTaste, type Brief } from '@/lib/lumi'
import { enforceRateLimit } from '@/lib/rate-limit'
import { aiConfigured, DEFAULT_AI_MODEL, requestOpenAI } from '@/lib/openai-responses'
import { hasProAccess } from '@/lib/pro-access'
import { runAgent } from '@/services/lumi-agent'
import { isAccountRequest } from '@/lib/lumi-agent'
import { lumiPicks, pacingCheck } from '@/services/lumi'

// The model may interpret a request. It cannot write memory, invent candidates,
// change the account, or relax an explicit runtime or watchlist constraint.
async function interpret(text: string, prior: Brief) {
  const result = await requestOpenAI('lumi-taste', {
    model: DEFAULT_AI_MODEL,
    instructions: 'Extract only preferences expressed in this new movie request, including corrections relative to the previous brief. Prefix a label with - to reduce it. For too slow use fast pacing, for too serious use humor and -intensity. Ignore time, titles and list sources. Never infer tastes from the title alone.',
    input: JSON.stringify({ prior, text }),
    text: { format: { type: 'json_schema', name: 'taste_change', strict: true, schema: {
      type: 'object', additionalProperties: false, required: ['changes'],
      properties: { changes: { type: 'array', items: { type: 'string', enum: Object.keys(tastes).flatMap(k => [k, '-' + k]) } } },
    } } },
    max_output_tokens: 180,
  }, 5000)
  const changes = JSON.parse(result?.text ?? '{}').changes
  return Array.isArray(changes) && changes.every(validTaste) ? changes : []
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions)
  const userId = session?.user.id
  if (!userId) return new Response(null, { status: 401 })
  const limited = await enforceRateLimit(request, { scope: 'lumi', identifier: userId, limit: 40, windowMs: 600000 })
  if (limited) return limited
  const body = await request.json().catch(() => null)
  if (typeof body?.text !== 'string' || body.text.length > 900) return new Response(null, { status: 400 })
  const text = body.text.trim()
  const raw = body.brief ?? {}
  const prior: Brief = {
    tastes: Array.isArray(raw.tastes) ? mergeTastes([], raw.tastes.slice(0, 60)) : [],
    limit: Number.isInteger(raw.limit) && raw.limit > 0 ? raw.limit : undefined,
    count: [1, 2, 3].includes(raw.count) ? raw.count : undefined,
    watchlist: raw.watchlist === true,
  }
  const seen = Array.isArray(body.seen) ? body.seen.filter(Number.isSafeInteger).slice(-120) : []
  const movie = Number.isSafeInteger(body.movie) && body.movie > 0 && body.movie <= 2147483647 ? body.movie : undefined
  const live = hasProAccess(session.user.email) && aiConfigured()
  const discover = body.discover === true
  const agent = !discover && isAccountRequest(text) && !/^use my ratings$/i.test(text)
  if (movie && !agent && /pac(e|ing)|slow|drag/i.test(text)) return Response.json(await pacingCheck(userId, movie))
  const brief: Brief = discover ? { tastes: [] } : refine(prior, text)
  if (agent && /(?:outside|beyond|ignore|off my|not on) (?:my )?watch\s?list/i.test(text)) brief.watchlist = false
  if (agent && !(prior.watchlist && brief.watchlist === false && !/collection|save|add/i.test(text))) {
    const previous = Array.isArray(body.previous) ? body.previous.slice(0, 12)
      .filter((id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647) : []
    const result = await runAgent(userId, text, brief, movie, previous, live)
    if (result) return Response.json({ ...result, changes: result.brief && !result.proposal ? extractTastes(text) : [] }, { headers: { 'Cache-Control': 'private, no-store' } })
    if (/^(add|save|delete|remove|mark|rate|move|set|create|log|put|dismiss|make)\b/i.test(text)) {
      return Response.json({ content: 'Please specify a title and a destination, like “Add Arrival to my watchlist”.' })
    }
  }
  let changes = extractTastes(text)
  if (!discover && live && !/^(use my ratings|pick for tonight|double feature|more like this|my watchlist)$/i.test(text)) {
    const inferred = await interpret(text, prior).catch(() => [])
    changes = mergeTastes(inferred, changes)
    brief.tastes = mergeTastes(brief.tastes, changes)
  }
  const { films, anchor } = await lumiPicks(userId, brief, seen, movie, discover)
  const summary = describe(brief)
  const intro = anchor ? 'More like ' + anchor : brief.watchlist ? 'From your watchlist' : 'My picks for you'
  const content = films.length ? [intro, summary].filter(Boolean).join('\n')
    : [summary, brief.watchlist ? 'No more matches in the watchlist shortlist. Try “any length” or “outside my watchlist”.'
      : 'I’m out of matches in this shortlist. Try “start over” or change the runtime.'].filter(Boolean).join('\n')
  return Response.json({ content, brief, films, changes, anchorId: movie }, { headers: { 'Cache-Control': 'private, no-store' } })
}
