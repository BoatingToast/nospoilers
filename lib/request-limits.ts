/** Parse bounded integer query parameters before constructing database queries. */
export function boundedInteger(value: string | null, fallback: number, max: number): number {
  if (!value || !/^\d+$/.test(value)) return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) return max
  return Math.max(1, Math.min(parsed, max))
}
