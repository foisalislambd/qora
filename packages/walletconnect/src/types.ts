import type { ProposalNamespaces, SessionNamespaces } from './caip.js'

export interface Metadata {
  name: string
  description: string
  url: string
  icons: string[]
  redirect?: { native?: string; universal?: string; linkMode?: boolean }
  verifyUrl?: string
}

export interface RelayProtocol {
  protocol: string
  data?: string
}

export interface Participant {
  publicKey: string
  metadata: Metadata
}

export interface ProposalParams {
  id: number
  expiryTimestamp?: number
  relays: RelayProtocol[]
  proposer: Participant
  requiredNamespaces: ProposalNamespaces
  optionalNamespaces?: ProposalNamespaces
  sessionProperties?: Record<string, string>
  pairingTopic: string
}

export interface Session {
  topic: string
  pairingTopic: string
  relay: RelayProtocol
  expiry: number
  acknowledged: boolean
  controller: string
  namespaces: SessionNamespaces
  requiredNamespaces: ProposalNamespaces
  optionalNamespaces: ProposalNamespaces
  sessionProperties?: Record<string, string>
  self: Participant
  peer: Participant
}

export interface Pairing {
  topic: string
  expiry: number
  relay: RelayProtocol
  active: boolean
  peerMetadata?: Metadata
  methods?: string[]
}

export interface SessionRequestEvent {
  id: number
  topic: string
  params: { request: { method: string; params: unknown; expiryTimestamp?: number }; chainId: string }
}

export type SignClientEvents = {
  session_proposal: { id: number; params: ProposalParams }
  session_request: SessionRequestEvent
  session_event: { id: number; topic: string; params: { event: { name: string; data: unknown }; chainId: string } }
  session_update: { id: number; topic: string; params: { namespaces: SessionNamespaces } }
  session_extend: { id: number; topic: string }
  session_ping: { id: number; topic: string }
  session_delete: { id: number; topic: string }
  session_expire: { topic: string }
  pairing_delete: { id: number; topic: string }
  proposal_expire: { id: number }
}
