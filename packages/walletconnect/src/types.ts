import type { Cacao, SessionAuthenticateRequest } from './auth.js'
import type { ProposalNamespaces, SessionNamespaces } from './caip.js'
import type { VerifyContext } from './verify.js'

export type TransportType = 'relay' | 'link_mode'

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
  /** `link_mode` when both apps support Link Mode and the session was established through it. */
  transportType?: TransportType
  /** CACAOs when the session came from `wc_sessionAuthenticate`. */
  authentication?: Cacao[]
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

export interface PendingAuthRequest extends SessionAuthenticateRequest {
  id: number
  pairingTopic: string
  transportType: TransportType
}

export type SignClientEvents = {
  session_proposal: { id: number; params: ProposalParams; verifyContext: VerifyContext }
  session_request: SessionRequestEvent & { verifyContext: VerifyContext }
  session_authenticate: { id: number; topic: string; params: SessionAuthenticateRequest; verifyContext: VerifyContext; transportType: TransportType }
  session_event: { id: number; topic: string; params: { event: { name: string; data: unknown }; chainId: string } }
  session_update: { id: number; topic: string; params: { namespaces: SessionNamespaces } }
  session_extend: { id: number; topic: string }
  session_ping: { id: number; topic: string }
  session_delete: { id: number; topic: string }
  session_expire: { topic: string }
  pairing_delete: { id: number; topic: string }
  proposal_expire: { id: number }
}
