export type EventMap = Record<string, unknown>
export type Listener<T> = (payload: T) => void

export interface Emitter<E extends EventMap> {
  on<K extends keyof E>(event: K, fn: Listener<E[K]>): () => void
  once<K extends keyof E>(event: K, fn: Listener<E[K]>): () => void
  off<K extends keyof E>(event: K, fn: Listener<E[K]>): void
  emit<K extends keyof E>(event: K, ...payload: E[K] extends undefined ? [] | [E[K]] : [E[K]]): void
  listenerCount(event: keyof E): number
  clear(): void
}

/** Tiny typed event emitter. */
export function createEmitter<E extends EventMap>(): Emitter<E> {
  const map = new Map<keyof E, Set<Listener<any>>>()
  const self: Emitter<E> = {
    on(event, fn) {
      if (!map.has(event)) map.set(event, new Set())
      map.get(event)!.add(fn)
      return () => self.off(event, fn)
    },
    once(event, fn) {
      const off = self.on(event, (p) => {
        off()
        fn(p)
      })
      return off
    },
    off(event, fn) {
      map.get(event)?.delete(fn)
    },
    emit(event, ...payload) {
      for (const fn of [...(map.get(event) ?? [])]) {
        try {
          fn(payload[0])
        } catch (e) {
          console.error('[qora] listener error', e)
        }
      }
    },
    listenerCount: (event) => map.get(event)?.size ?? 0,
    clear: () => map.clear(),
  }
  return self
}
