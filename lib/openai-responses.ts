import 'server-only'
import { consumeRateLimit } from '@/lib/rate-limit'
import { boundedInteger } from '@/lib/request-limits'

export const DEFAULT_AI_MODEL = 'gpt-4o-mini'

interface OpenAIRequest {
  model: string
  instructions: string
  input: string | Array<{ role: 'user' | 'assistant'; content: string }>
  max_output_tokens: number
  text?: { format: { type: 'json_schema'; name: string; strict: true; schema: Record<string, unknown> } }
}

interface OpenAIResponse {
  status?: string
  output?: Array<{ content?: Array<{ type?: string; text?: string }> }>
  usage?: { input_tokens?: number; output_tokens?: number }
}

interface ResponseResult {
  text: string
  latencyMs: number
  inputTokens: number
  outputTokens: number
}

const MAX_PAYLOAD_BYTES = 64 * 1024
const MAX_OUTPUT_TOKENS = 4_096
let inFlight = 0
let cooldownUntil = 0

export function aiConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim())
}

/** Shared server-only gateway for synchronous Responses API calls. */
export async function requestOpenAI(
  feature: string,
  input: OpenAIRequest,
  timeoutMs: number,
): Promise<ResponseResult | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return null
  const maxConcurrent = boundedInteger(process.env.OPENAI_MAX_CONCURRENT_REQUESTS ?? null, 4, 64)
  if (inFlight >= maxConcurrent || Date.now() < cooldownUntil) return null
  if (!Number.isInteger(input.max_output_tokens) || input.max_output_tokens < 1 || input.max_output_tokens > MAX_OUTPUT_TOKENS) return null
  const body = JSON.stringify({ ...input, store: false })
  if (Buffer.byteLength(body, 'utf8') > MAX_PAYLOAD_BYTES) return null

  inFlight++
  const startedAt = Date.now()
  try {
    // The shared database budget limits paid requests across all workers and
    // features. If it cannot be checked, use the caller's fallback.
    const limit = boundedInteger(process.env.OPENAI_DAILY_REQUEST_LIMIT ?? null, 10_000, 1_000_000)
    const budget = await consumeRateLimit({
      scope: 'openai-daily', identifier: 'all-features', limit, windowMs: 86_400_000,
    })
    if (!budget.allowed) return null

    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    })
    const requestId = response.headers.get('x-request-id')
    if (!response.ok) {
      if (response.status === 429 || response.status >= 500) {
        const retryAfter = Number(response.headers.get('retry-after'))
        cooldownUntil = Date.now() + (retryAfter > 0 ? Math.min(retryAfter * 1000, 60_000) : 5_000)
      }
      await response.body?.cancel().catch(() => undefined)
      console.warn(JSON.stringify({ event: 'ai_request_failed', feature, model: input.model, status: response.status, requestId, latencyMs: Date.now() - startedAt }))
      return null
    }
    const result = await response.json() as OpenAIResponse
    const inputTokens = result.usage?.input_tokens ?? 0
    const outputTokens = result.usage?.output_tokens ?? 0
    const latencyMs = Date.now() - startedAt
    console.info(JSON.stringify({ event: 'ai_request', feature, model: input.model, requestId, inputTokens, outputTokens, latencyMs, status: result.status }))
    if (result.status === 'incomplete' || result.status === 'failed') return null
    const text = result.output?.flatMap(item => item.content ?? [])
      .filter(item => item.type === 'output_text' && typeof item.text === 'string')
      .map(item => item.text?.trim()).filter(Boolean).join('\n') ?? ''
    return text ? { text, latencyMs, inputTokens, outputTokens } : null
  } catch (error) {
    console.warn(JSON.stringify({ event: 'ai_request_unavailable', feature, model: input.model, latencyMs: Date.now() - startedAt, error: error instanceof Error ? error.name : 'UnknownError' }))
    return null
  } finally {
    inFlight--
  }
}
