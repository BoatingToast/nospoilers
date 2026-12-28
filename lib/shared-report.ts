import type { AdminRange } from './admin-range'

/** Only for aggregate reports with no viewer-specific inputs. Authorization stays on the page. */
export function sharedReport<T>(load: (range: AdminRange) => Promise<T>) {
  const entries = new Map<string, { result: Promise<T>; expires: number }>()
  return (range: AdminRange) => {
    const key = range.days + '/' + range.since.getTime()
    const cached = entries.get(key)
    if (cached && cached.expires > Date.now()) return cached.result

    // Four supported windows. Bound the map across UTC midnight too.
    if (entries.size >= 8) entries.delete(entries.keys().next().value!)
    const entry = { result: load(range), expires: Infinity }
    entries.set(key, entry)
    entry.result.then(() => {
      entry.expires = Date.now() + 60_000
    }, () => {
      if (entries.get(key) === entry) entries.delete(key)
    })
    return entry.result
  }
}
