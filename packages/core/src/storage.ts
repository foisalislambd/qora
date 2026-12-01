export interface BaseStorage {
  getItem(key: string): string | null | Promise<string | null>
  setItem(key: string, value: string): void | Promise<void>
  removeItem(key: string): void | Promise<void>
}

export interface Storage {
  key: string
  getItem<T>(key: string, fallback?: T): Promise<T | null>
  setItem(key: string, value: unknown): Promise<void>
  removeItem(key: string): Promise<void>
}

export function memoryStorage(): BaseStorage {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }
}

export const noopStorage: BaseStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }

/** Cookie storage for SSR frameworks (read the cookie on the server to hydrate). */
export function cookieStorage(opts: { maxAge?: number; path?: string } = {}): BaseStorage {
  const { maxAge = 60 * 60 * 24 * 30, path = '/' } = opts
  return {
    getItem(k) {
      if (typeof document === 'undefined') return null
      const m = document.cookie.split('; ').find((c) => c.startsWith(k + '='))
      return m ? decodeURIComponent(m.slice(k.length + 1)) : null
    },
    setItem(k, v) {
      if (typeof document !== 'undefined')
        document.cookie = `${k}=${encodeURIComponent(v)};path=${path};max-age=${maxAge};samesite=lax`
    },
    removeItem(k) {
      if (typeof document !== 'undefined') document.cookie = `${k}=;path=${path};max-age=-1`
    },
  }
}

const replacer = (_: string, v: unknown) => (typeof v === 'bigint' ? { __bigint: v.toString() } : v instanceof Map ? { __map: [...v] } : v)
const reviver = (_: string, v: any) => (v && typeof v === 'object' ? ('__bigint' in v ? BigInt(v.__bigint) : '__map' in v ? new Map(v.__map) : v) : v)
export const serialize = (v: unknown): string => JSON.stringify(v, replacer)
export const deserialize = <T>(s: string): T => JSON.parse(s, reviver)

/** Namespaced, JSON (bigint/Map-aware) storage wrapper. Defaults to localStorage in browsers. */
export function createStorage(opts: { storage?: BaseStorage; key?: string } = {}): Storage {
  const key = opts.key ?? 'qora'
  const base =
    opts.storage ?? (typeof window !== 'undefined' && window.localStorage ? window.localStorage : memoryStorage())
  return {
    key,
    async getItem(k, fallback) {
      try {
        const raw = await base.getItem(`${key}.${k}`)
        return raw == null ? (fallback ?? null) : deserialize(raw)
      } catch {
        return fallback ?? null
      }
    },
    async setItem(k, v) {
      try {
        if (v === null) await base.removeItem(`${key}.${k}`)
        else await base.setItem(`${key}.${k}`, serialize(v))
      } catch {}
    },
    async removeItem(k) {
      try {
        await base.removeItem(`${key}.${k}`)
      } catch {}
    },
  }
}
