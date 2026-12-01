/** CAIP-2 chain id: `namespace:reference`, e.g. `eip155:1`. */
export interface ChainId {
  namespace: string
  reference: string
}
/** CAIP-10 account id: `namespace:reference:address`. */
export interface AccountId extends ChainId {
  address: string
}

export function parseChainId(id: string): ChainId {
  const m = /^([-a-z0-9]{3,8}):([-_a-zA-Z0-9]{1,32})$/.exec(id)
  if (!m) throw new Error(`Invalid CAIP-2 chain id: ${id}`)
  return { namespace: m[1]!, reference: m[2]! }
}
export const formatChainId = (c: ChainId): string => `${c.namespace}:${c.reference}`

export function parseAccountId(id: string): AccountId {
  const m = /^([-a-z0-9]{3,8}):([-_a-zA-Z0-9]{1,32}):([-.%a-zA-Z0-9]{1,128})$/.exec(id)
  if (!m) throw new Error(`Invalid CAIP-10 account id: ${id}`)
  return { namespace: m[1]!, reference: m[2]!, address: m[3]! }
}
export const formatAccountId = (a: AccountId): string => `${a.namespace}:${a.reference}:${a.address}`

/** CAIP-25 proposal namespace. */
export interface ProposalNamespace {
  chains?: string[]
  methods: string[]
  events: string[]
}
/** CAIP-25 session namespace (approved by the wallet). */
export interface SessionNamespace {
  chains?: string[]
  accounts: string[]
  methods: string[]
  events: string[]
}
export type ProposalNamespaces = Record<string, ProposalNamespace>
export type SessionNamespaces = Record<string, SessionNamespace>

export const EIP155_METHODS = [
  'eth_sendTransaction',
  'personal_sign',
  'eth_signTypedData_v4',
  'eth_signTypedData',
  'eth_sign',
  'eth_signTransaction',
  'wallet_switchEthereumChain',
  'wallet_addEthereumChain',
  'wallet_getCapabilities',
  'wallet_sendCalls',
  'wallet_getCallsStatus',
  'wallet_showCallsStatus',
  'wallet_watchAsset',
  'wallet_getPermissions',
  'wallet_requestPermissions',
  'eth_accounts',
  'eth_requestAccounts',
  'eth_chainId',
]
export const EIP155_EVENTS = ['chainChanged', 'accountsChanged']

/** Build eip155 proposal namespaces for a set of numeric chain ids. */
export function eip155Namespaces(chainIds: readonly number[], methods = EIP155_METHODS, events = EIP155_EVENTS): ProposalNamespaces {
  return { eip155: { chains: chainIds.map((id) => `eip155:${id}`), methods: [...methods], events: [...events] } }
}

export function getNamespaceChains(ns: SessionNamespace | ProposalNamespace, key: string): string[] {
  const fromAccounts =
    'accounts' in ns
      ? ns.accounts.map((a) => {
          const p = parseAccountId(a)
          return `${p.namespace}:${p.reference}`
        })
      : []
  const explicit = ns.chains ?? (key.includes(':') ? [key] : [])
  return [...new Set([...explicit, ...fromAccounts])]
}

export function getAccountsFromNamespaces(namespaces: SessionNamespaces, keys?: string[]): string[] {
  return Object.entries(namespaces)
    .filter(([k]) => !keys || keys.includes(k))
    .flatMap(([, ns]) => ns.accounts)
}

/** True if a session satisfies every required namespace (chains/methods/events). */
export function isConformingNamespaces(required: ProposalNamespaces, approved: SessionNamespaces): boolean {
  for (const [key, req] of Object.entries(required)) {
    const nsKey = key.split(':')[0]!
    const ns = approved[key] ?? approved[nsKey]
    if (!ns) return false
    const chains = getNamespaceChains(ns, key)
    const reqChains = req.chains ?? (key.includes(':') ? [key] : [])
    if (!reqChains.every((c) => chains.includes(c))) return false
    if (!req.methods.every((m) => ns.methods.includes(m))) return false
    if (!req.events.every((e) => ns.events.includes(e))) return false
  }
  return true
}

/** Merge proposal namespaces (required ∪ optional) into one map. */
export function mergeNamespaces(a: ProposalNamespaces = {}, b: ProposalNamespaces = {}): ProposalNamespaces {
  const out: ProposalNamespaces = structuredClone(a)
  for (const [k, v] of Object.entries(b)) {
    const cur = out[k]
    out[k] = cur
      ? {
          chains: [...new Set([...(cur.chains ?? []), ...(v.chains ?? [])])],
          methods: [...new Set([...cur.methods, ...v.methods])],
          events: [...new Set([...cur.events, ...v.events])],
        }
      : structuredClone(v)
  }
  return out
}
