import { audienceApiError, audienceUser } from '@/lib/audience-api'
import { AudienceError, csvCell } from '@/lib/audience-engine'
import { parseRange } from '@/lib/admin-range'
import { prisma } from '@/lib/db'
import { EXPORTS, exportRows, type ExportName } from '@/services/admin-platform'

export async function GET(request: Request) {
  try {
    const admin = await audienceUser(true)
    const params = new URL(request.url).searchParams
    const dataset = params.get('dataset') ?? ''
    if (!Object.hasOwn(EXPORTS, dataset)) throw new AudienceError('Choose a supported export.')
    const range = parseRange(params.get('range') ?? undefined)
    const rows = await exportRows(dataset as ExportName, range) as Array<Record<string, unknown>>
    await prisma.audienceAudit.create({
      data: { actorId: admin.id, action: 'platform.exported', targetId: dataset, detail: { rows: rows.length, range: range.value } },
    })
    const columns = Object.keys(rows[0] ?? {})
    const cell = (value: unknown) => csvCell(value instanceof Date ? value.toISOString() : Array.isArray(value) ? value.join('; ') : value)
    const csv = [columns.map(csvCell).join(','), ...rows.map(row => columns.map(column => cell(row[column])).join(','))].join('\r\n')
    return new Response(csv, { headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="nospoilers-${dataset}-${range.value}.csv"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    } })
  } catch (error) {
    return audienceApiError(error)
  }
}
