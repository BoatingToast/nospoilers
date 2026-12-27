export const ADMIN_RANGES = [
  { value: '7d', label: '7 days', days: 7 },
  { value: '30d', label: '30 days', days: 30 },
  { value: '90d', label: '90 days', days: 90 },
  { value: '180d', label: '180 days', days: 180 },
] as const

export interface AdminRange {
  value: string
  label: string
  days: number
  /** Start of the first UTC day in the window. Today is the last day. */
  since: Date
  previousSince: Date
}

export type AdminSearchParams = Promise<Record<string, string | string[] | undefined>>

export function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

export function parseRange(value: string | string[] | undefined, now = Date.now()): AdminRange {
  const range = ADMIN_RANGES.find(option => option.value === firstParam(value)) ?? ADMIN_RANGES[1]
  const today = Math.floor(now / 86_400_000) * 86_400_000
  const since = today - (range.days - 1) * 86_400_000
  return { ...range, since: new Date(since), previousSince: new Date(since - range.days * 86_400_000) }
}

/** Percent change, or null when there is no earlier value to compare with. */
export function percentChange(current: number, previous: number): number | null {
  return previous > 0 ? ((current - previous) / previous) * 100 : null
}

/** Every UTC day in the window, so days without activity show as zero. */
export function fillDays(rows: Array<{ day: string; value: number }>, since: Date, days: number) {
  const values = new Map(rows.map(row => [row.day, row.value]))
  return Array.from({ length: days }, (_, index) => {
    const day = new Date(since.getTime() + index * 86_400_000).toISOString().slice(0, 10)
    return { day, value: values.get(day) ?? 0 }
  })
}
