/** Minimal async key-value storage (compatible with localStorage-like and @qora/core storages). */
export interface KeyValueStorage {
  getItem(key: string): unknown | Promise<unknown>
  setItem(key: string, value: unknown): void | Promise<void>
  removeItem(key: string): void | Promise<void>
}

export function memoryKV(): KeyValueStorage {
  const m = new Map<string, unknown>()
  return { getItem: (k) => structuredClone(m.get(k) ?? null), setItem: (k, v) => void m.set(k, structuredClone(v)), removeItem: (k) => void m.delete(k) }
}

/** JSON wrapper over window.localStorage (falls back to memory outside browsers). */
export function localKV(): KeyValueStorage {
  const ls = typeof window !== 'undefined' ? window.localStorage : undefined
  if (!ls) return memoryKV()
  return {
    getItem: (k) => {
      const v = ls.getItem(k)
      try {
        return v == null ? null : JSON.parse(v)
      } catch {
        return null
      }
    },
    setItem: (k, v) => ls.setItem(k, JSON.stringify(v)),
    removeItem: (k) => ls.removeItem(k),
  }
}
