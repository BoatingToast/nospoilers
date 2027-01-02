import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { recordRequest } from '@/services/lumi-research'
import { prisma } from '@/lib/db'
import { label } from '@/lib/lumi'
import { hasProAccess } from '@/lib/pro-access'
import { aiConfigured, DEFAULT_AI_MODEL, requestOpenAI } from '@/lib/openai-responses'
import { enforceRateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'

type MessageRole = 'assistant' | 'user'

interface IncomingMessage {
  role: MessageRole
  content: string
}

interface ConciergeBody {
  messages?: IncomingMessage[]
  context?: {
    avatarName?: string
    silhouette?: string
    energy?: string
    watchProgress?: number
  }
}

const SYSTEM_INSTRUCTIONS = `You are Lumi, the NoSpoilers Pro cinema companion.

Your job is to reduce decision fatigue and make one confident, personalized movie-night recommendation. You can reason from mood, runtime, company, genre, craft preferences, the user's ratings, and explicitly supplied context.

Account operations run in the NoSpoilers tools. Never claim a change occurred from a text reply. Only the on-screen confirmation receipt establishes success.
Preferences are saved only with the Remember button. Never claim you saved or deleted anything in chat.
Spoiler safety is absolute:
- Never reveal plot events, twists, endings, surprise appearances, character fates, scene descriptions, or trailer-derived story details.
- Describe movies only through spoiler-free qualities such as pace, tone, intensity, visual style, sound, performance style, genre, runtime, and broad craft.
- Do not invent access to the user's account, ratings, watchlist, or history. Use only context present in the conversation.
- If there is not enough information, ask for one useful constraint instead of giving a long questionnaire.
- Prefer one decisive recommendation or one tightly designed double feature over a long list.
- Keep replies warm, concise, and under 130 words unless the user asks for more.`

function sanitizeMessages(messages: unknown): IncomingMessage[] | null {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 20) return null

  const sanitized: IncomingMessage[] = []
  for (const message of messages) {
    if (!message || typeof message !== 'object') return null
    const candidate = message as Partial<IncomingMessage>
    if ((candidate.role !== 'assistant' && candidate.role !== 'user') || typeof candidate.content !== 'string') return null
    const content = candidate.content.trim()
    if (!content || content.length > 1_200) return null
    sanitized.push({ role: candidate.role, content })
  }
  return sanitized.slice(-12)
}

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email || !hasProAccess(session.user.email)) {
    return NextResponse.json(
      { code: 'PRO_REQUIRED', message: 'NoSpoilers Pro preview access is required.' },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }

  return NextResponse.json(
    {
      configured: aiConfigured(),
      model: DEFAULT_AI_MODEL,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email || !hasProAccess(session.user.email)) {
    return NextResponse.json(
      {
        code: 'PRO_REQUIRED',
        message: 'Live Lumi replies require NoSpoilers Pro access.',
      },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }

  const rateLimited = await enforceRateLimit(request, {
    scope: 'pro-concierge',
    limit: 16,
    windowMs: 10 * 60 * 1_000,
    identifier: `user:${session.user.id}`,
  })
  if (rateLimited) return rateLimited

  let body: ConciergeBody
  try {
    body = await request.json() as ConciergeBody
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const messages = sanitizeMessages(body?.messages)
  if (!messages) {
    return NextResponse.json({ message: 'Provide between 1 and 20 valid messages.' }, { status: 400 })
  }

  if (!aiConfigured()) {
    return NextResponse.json(
      {
        code: 'AI_NOT_CONFIGURED',
        message: 'Live Lumi replies are ready to activate when OPENAI_API_KEY is configured.',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const context = body.context ?? {}
  const safeProgress = Number.isFinite(context.watchProgress)
    ? Math.max(0, Math.min(100, Number(context.watchProgress)))
    : undefined
  const last = messages.at(-1)
  if (last?.role === 'user') {
    await recordRequest(session.user.id, last.content, new Date()).catch(() => console.warn('[lumi] research unavailable'))
  }
  const memory = await prisma.lumiMemory.findUnique({ where: { userId: session.user.id } }).catch(() => null)
  const contextLine = [
    memory?.preferences.length ? 'Saved movie preferences (current request takes priority): ' + memory.preferences.map(label).join(', ') : null,
    context.avatarName ? `Taste-twin name: ${String(context.avatarName).slice(0, 24)}` : null,
    context.silhouette ? `Identity style: ${String(context.silhouette).slice(0, 24)}` : null,
    context.energy ? `Current energy: ${String(context.energy).slice(0, 24)}` : null,
    safeProgress !== undefined ? `Current story-progress boundary: ${safeProgress}%` : null,
  ].filter(Boolean).join('. ')

  const result = await requestOpenAI('concierge', {
    model: DEFAULT_AI_MODEL,
    instructions: `${SYSTEM_INSTRUCTIONS}${contextLine ? `\n\nCurrent non-plot context: ${contextLine}.` : ''}`,
    input: messages,
    max_output_tokens: 320,
  }, 20_000)
  if (!result) {
    return NextResponse.json(
      { message: 'Lumi is temporarily unavailable. Please try again.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  return NextResponse.json(
    { message: result.text, model: DEFAULT_AI_MODEL },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}
