/** A message waiting in a topic mailbox (store-and-forward). */
export interface StoredMessage {
  id: string
  topic: string
  message: string
  tag: number
  publishedAt: number
  /** ms epoch */
  expiresAt: number
  /** client id (did:key) of the publisher — never echoed back to it */
  publisher: string
  attestation?: string
}

/**
 * Pluggable relay storage. Implementations must be safe to share between relay nodes:
 * the mailbox and delivery acks live here, and `broadcast`/`onBroadcast` fan new
 * messages out to every node so subscribers connected elsewhere receive them live.
 */
export interface RelayStorage {
  /** Store a message; returns false if an identical message is already stored for the topic. */
  addMessage(m: StoredMessage, maxPerTopic: number): Promise<boolean>
  /** Unexpired messages for a topic, oldest first. */
  getMessages(topic: string): Promise<StoredMessage[]>
  /** Record that `clientId` acknowledged `messageId` (kept until the message expires). */
  markDelivered(clientId: string, m: StoredMessage): Promise<void>
  /** Which of these message ids `clientId` already acknowledged. */
  delivered(clientId: string, messageIds: string[]): Promise<Set<string>>
  /** Fan a freshly stored message out to all nodes (including this one). */
  broadcast(m: StoredMessage): Promise<void>
  onBroadcast(fn: (m: StoredMessage) => void): void
  /** Drop expired data (no-op for stores with native TTLs). */
  sweep(): Promise<void>
  /** Readiness probe. */
  ping(): Promise<boolean>
  stats(): Promise<{ topics: number; messages: number }>
  close(): Promise<void>
}

/** Single-process in-memory storage (default). */
export class MemoryStorage implements RelayStorage {
  private mailbox = new Map<string, StoredMessage[]>()
  private acks = new Map<string, number>() // `${clientId}|${messageId}` -> expiresAt
  private handlers = new Set<(m: StoredMessage) => void>()

  async addMessage(m: StoredMessage, maxPerTopic: number) {
    const list = this.mailbox.get(m.topic) ?? []
    if (list.some((x) => x.message === m.message && x.expiresAt > Date.now())) return false
    list.push(m)
    while (list.length > maxPerTopic) list.shift()
    this.mailbox.set(m.topic, list)
    return true
  }
  async getMessages(topic: string) {
    const t = Date.now()
    return (this.mailbox.get(topic) ?? []).filter((m) => m.expiresAt > t)
  }
  async markDelivered(clientId: string, m: StoredMessage) {
    this.acks.set(`${clientId}|${m.id}`, m.expiresAt)
  }
  async delivered(clientId: string, ids: string[]) {
    return new Set(ids.filter((id) => this.acks.has(`${clientId}|${id}`)))
  }
  async broadcast(m: StoredMessage) {
    this.handlers.forEach((h) => h(m))
  }
  onBroadcast(fn: (m: StoredMessage) => void) {
    this.handlers.add(fn)
  }
  async sweep() {
    const t = Date.now()
    for (const [topic, list] of this.mailbox) {
      const kept = list.filter((m) => m.expiresAt > t)
      if (kept.length) this.mailbox.set(topic, kept)
      else this.mailbox.delete(topic)
    }
    for (const [k, exp] of this.acks) if (exp <= t) this.acks.delete(k)
  }
  async ping() {
    return true
  }
  async stats() {
    let messages = 0
    for (const l of this.mailbox.values()) messages += l.length
    return { topics: this.mailbox.size, messages }
  }
  async close() {}
}
