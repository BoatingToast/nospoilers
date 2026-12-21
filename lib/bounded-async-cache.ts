/** Read-through cache for shared, short-lived catalog data. */
export function createBoundedAsyncCache<T>(maxEntries: number, ttlMs: number, now = Date.now) {
  const entries = new Map<string, { promise: Promise<T>; expiresAt: number | null }>()

  return {
    get(key: string, load: () => Promise<T>): Promise<T> {
      const existing = entries.get(key)
      if (existing && (existing.expiresAt === null || existing.expiresAt > now())) {
        entries.delete(key)
        entries.set(key, existing)
        return existing.promise
      }
      entries.delete(key)

      // Keep in-flight work attached to its key. Evict the least recently used
      // completed value and apply backpressure if every slot is in use.
      if (entries.size >= maxEntries) {
        for (const [entryKey, value] of entries) {
          if (value.expiresAt !== null) {
            entries.delete(entryKey)
            break
          }
        }
        if (entries.size >= maxEntries) return Promise.reject(new Error('Catalog cache capacity exceeded'))
      }

      const entry = { promise: Promise.resolve().then(load), expiresAt: null as number | null }
      entries.set(key, entry)
      entry.promise.then(
        () => { entry.expiresAt = now() + ttlMs },
        () => { if (entries.get(key) === entry) entries.delete(key) },
      )
      return entry.promise
    },
  }
}
