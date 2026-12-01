export class QoraError extends Error {
  code?: number
  cause?: unknown
  constructor(message: string, opts: { code?: number; cause?: unknown } = {}) {
    super(message)
    this.name = 'QoraError'
    this.code = opts.code
    this.cause = opts.cause
  }
}
export class ConnectorNotConnectedError extends QoraError {
  constructor() {
    super('Connector not connected')
    this.name = 'ConnectorNotConnectedError'
  }
}
export class ProviderNotFoundError extends QoraError {
  constructor(name = 'Provider') {
    super(`${name} not found`)
    this.name = 'ProviderNotFoundError'
  }
}
export class ChainNotConfiguredError extends QoraError {
  constructor(id?: number) {
    super(`Chain ${id ?? ''} not configured`.replace('  ', ' '))
    this.name = 'ChainNotConfiguredError'
  }
}
export class UserRejectedRequestError extends QoraError {
  constructor(cause?: unknown) {
    super('User rejected the request', { code: 4001, cause })
    this.name = 'UserRejectedRequestError'
  }
}
export class SwitchChainError extends QoraError {
  constructor(cause?: unknown) {
    super('Failed to switch chain', { cause })
    this.name = 'SwitchChainError'
  }
}
export const isUserRejection = (e: unknown): boolean => {
  const err = e as { code?: number; message?: string; cause?: unknown }
  return err?.code === 4001 || err?.code === 5000 || /user (rejected|denied|cancel)/i.test(err?.message ?? '')
}
/** Normalise any provider error. */
export function normalizeError(e: unknown): Error {
  if (e instanceof QoraError) return e
  if (isUserRejection(e)) return new UserRejectedRequestError(e)
  const err = e as { code?: number; message?: string }
  return new QoraError(err?.message ?? String(e), { code: err?.code, cause: e })
}
