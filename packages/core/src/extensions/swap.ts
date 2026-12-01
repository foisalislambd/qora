/**
 * Swaps / bridging — a pluggable quote-provider interface plus a generic executor.
 * qora runs no liquidity routing itself; quotes come from an aggregator (LI.FI adapter included,
 * keyless with rate limits; 0x, 1inch, Uniswap Trading API, Relay, Socket… via `SwapProvider`).
 */
import { type Address, type Hex, encodeFunctionData, parseAbi } from '@qora/utils'
import type { Config } from '../config.js'
import { QoraError } from '../errors.js'
import { getAccount } from '../actions/connection.js'
import { readContract, waitForTransactionReceipt } from '../actions/read.js'
import { sendTransaction } from '../actions/wallet.js'

export const NATIVE_TOKEN = '0x0000000000000000000000000000000000000000' as const

export interface SwapQuoteRequest {
  chainId: number
  /** Destination chain for cross-chain swaps (defaults to `chainId`). */
  toChainId?: number
  sellToken: Address
  buyToken: Address
  sellAmount: bigint
  taker: Address
  recipient?: Address
  /** Default 50 (0.5%). */
  slippageBps?: number
}

export interface SwapQuote {
  provider: string
  route?: string
  chainId: number
  toChainId: number
  sellToken: Address
  buyToken: Address
  sellAmount: bigint
  buyAmount: bigint
  minBuyAmount: bigint
  /** ERC-20 spender to approve before executing (absent for native sells). */
  allowanceTarget?: Address
  tx: { to: Address; data: Hex; value: bigint; gas?: bigint }
  /** Unix ms. */
  expiresAt?: number
  raw?: unknown
}

export interface SwapProvider {
  id: string
  name: string
  getQuote(req: SwapQuoteRequest, opts?: { signal?: AbortSignal }): Promise<SwapQuote>
}

export class SwapError extends QoraError {
  override name = 'SwapError'
}

const erc20 = parseAbi([
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
])
const isNative = (t: string) => /^0x0{40}$/i.test(t) || /^0xe{40}$/i.test(t)

export async function getSwapQuote(
  config: Config,
  provider: SwapProvider,
  req: Omit<SwapQuoteRequest, 'taker' | 'chainId'> & { taker?: Address; chainId?: number },
): Promise<SwapQuote> {
  const acct = getAccount(config)
  const taker = req.taker ?? acct.address
  if (!taker) throw new SwapError('No taker address (connect a wallet or pass `taker`)')
  return provider.getQuote({ ...req, taker, chainId: req.chainId ?? acct.chainId ?? config.getState().chainId })
}

/** Approve (if needed, exact amount by default) then send the quote's transaction. */
export async function executeSwap(
  config: Config,
  p: { quote: SwapQuote; approval?: 'exact' | 'max' | 'skip'; waitForApproval?: boolean },
): Promise<{ hash: Hex; approvalHash?: Hex }> {
  const { quote } = p
  if (quote.expiresAt && Date.now() > quote.expiresAt) throw new SwapError('Quote expired — fetch a new one')
  const owner = getAccount(config).address
  if (!owner) throw new SwapError('Not connected')
  let approvalHash: Hex | undefined
  if (!isNative(quote.sellToken) && quote.allowanceTarget && p.approval !== 'skip') {
    const allowance = (await readContract(config, {
      address: quote.sellToken,
      abi: erc20,
      functionName: 'allowance',
      args: [owner, quote.allowanceTarget],
      chainId: quote.chainId,
    })) as bigint
    if (allowance < quote.sellAmount) {
      const amount = p.approval === 'max' ? 2n ** 256n - 1n : quote.sellAmount
      approvalHash = await sendTransaction(config, {
        to: quote.sellToken,
        data: encodeFunctionData({ abi: erc20, functionName: 'approve', args: [quote.allowanceTarget, amount] }),
        chainId: quote.chainId,
      })
      if (p.waitForApproval !== false) await waitForTransactionReceipt(config, { hash: approvalHash, chainId: quote.chainId })
    }
  }
  const hash = await sendTransaction(config, { to: quote.tx.to, data: quote.tx.data, value: quote.tx.value, gas: quote.tx.gas, chainId: quote.chainId })
  return { hash, approvalHash }
}

/** LI.FI aggregator (same-chain swaps + bridges). Public API works without a key at low rate limits. */
export function lifi(opts: { integrator?: string; apiKey?: string; apiUrl?: string; fetch?: typeof fetch } = {}): SwapProvider {
  const base = opts.apiUrl ?? 'https://li.quest/v1'
  return {
    id: 'lifi',
    name: 'LI.FI',
    async getQuote(r, o) {
      const q = new URLSearchParams({
        fromChain: String(r.chainId),
        toChain: String(r.toChainId ?? r.chainId),
        fromToken: r.sellToken,
        toToken: r.buyToken,
        fromAmount: r.sellAmount.toString(),
        fromAddress: r.taker,
        slippage: String((r.slippageBps ?? 50) / 10_000),
        integrator: opts.integrator ?? 'qora',
      })
      if (r.recipient) q.set('toAddress', r.recipient)
      const res = await (opts.fetch ?? globalThis.fetch)(`${base}/quote?${q}`, {
        signal: o?.signal,
        headers: opts.apiKey ? { 'x-lifi-api-key': opts.apiKey } : {},
      })
      const j = (await res.json()) as any
      if (!res.ok) throw new SwapError(`LI.FI: ${j?.message ?? res.status}`, { code: res.status })
      const tx = j.transactionRequest
      return {
        provider: 'lifi',
        route: j.tool,
        chainId: r.chainId,
        toChainId: r.toChainId ?? r.chainId,
        sellToken: r.sellToken,
        buyToken: r.buyToken,
        sellAmount: BigInt(j.action.fromAmount),
        buyAmount: BigInt(j.estimate.toAmount),
        minBuyAmount: BigInt(j.estimate.toAmountMin),
        allowanceTarget: isNative(r.sellToken) ? undefined : j.estimate.approvalAddress,
        tx: { to: tx.to, data: tx.data, value: BigInt(tx.value ?? 0), gas: tx.gasLimit ? BigInt(tx.gasLimit) : undefined },
        raw: j,
      }
    },
  }
}
