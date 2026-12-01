import { useState } from 'react'
import {
  useAccount,
  useBalance,
  useBlockNumber,
  useDisconnect,
  useModal,
  useSendTransaction,
  useSignIn,
  useSignMessage,
  useSignTypedData,
  useSwitchChain,
  useWaitForTransactionReceipt,
  useReadContract,
  useCapabilities,
} from '@qora/react'
import { parseAbi, parseEther } from '@qora/utils'

const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function symbol() view returns (string)'])

const card: React.CSSProperties = { border: '1px solid #8883', borderRadius: 14, padding: 16, display: 'grid', gap: 8 }
const btn: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: 10,
  border: '1px solid #8885',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
  font: 'inherit',
}

export function App() {
  const account = useAccount()
  const modal = useModal()
  const { data: balance } = useBalance({ refetchInterval: 15_000 })
  const { data: block } = useBlockNumber({ watch: true })
  const { switchChain, chains } = useSwitchChain()
  const { disconnect } = useDisconnect()
  const sign = useSignMessage()
  const typed = useSignTypedData()
  const siwe = useSignIn()
  const tx = useSendTransaction()
  const receipt = useWaitForTransactionReceipt({ hash: tx.data })
  const caps = useCapabilities()
  const usdc = useReadContract({
    address: USDC_BASE,
    abi: erc20,
    functionName: 'balanceOf',
    args: [account.address ?? '0x0000000000000000000000000000000000000000'],
    chainId: 8453,
    enabled: !!account.address,
  })
  const [to, setTo] = useState('')

  return (
    <main style={{ maxWidth: 760, margin: '40px auto', padding: 16, fontFamily: 'system-ui, sans-serif', display: 'grid', gap: 16 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0 }}>qora</h1>
        <qora-button />
      </header>
      <p style={{ margin: 0, opacity: 0.7 }}>Lightweight, all-in-one wallet connection — written from scratch. Block #{block?.toString() ?? '…'}</p>

      {!account.isConnected ? (
        <section style={card}>
          <p>Status: {account.status}</p>
          <button style={btn} onClick={() => modal.open()}>
            Open connect modal
          </button>
        </section>
      ) : (
        <>
          <section style={card}>
            <b>Account</b>
            <code>{account.address}</code>
            <span>
              Chain: {account.chain?.name ?? account.chainId} · via {account.connector?.name}
            </span>
            <span>Balance: {balance ? `${balance.formatted} ${balance.symbol}` : '…'}</span>
            <span>USDC on Base: {usdc.data !== undefined ? (Number(usdc.data) / 1e6).toFixed(2) : '…'}</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {chains.map((c) => (
                <button key={c.id} style={{ ...btn, fontWeight: c.id === account.chainId ? 700 : 400 }} onClick={() => switchChain({ chainId: c.id })}>
                  {c.name}
                </button>
              ))}
            </div>
            <button style={btn} onClick={() => disconnect()}>
              Disconnect
            </button>
          </section>

          <section style={card}>
            <b>Sign</b>
            <button style={btn} onClick={() => sign.signMessage({ message: 'Hello from qora 👋' })}>
              personal_sign
            </button>
            {sign.data && <code style={{ wordBreak: 'break-all' }}>{sign.data}</code>}
            <button
              style={btn}
              onClick={() =>
                typed.signTypedData({
                  domain: { name: 'qora', version: '1', chainId: account.chainId },
                  types: {
                    Greeting: [
                      { name: 'text', type: 'string' },
                      { name: 'from', type: 'address' },
                    ],
                  },
                  primaryType: 'Greeting',
                  message: { text: 'gm', from: account.address },
                })
              }
            >
              eth_signTypedData_v4
            </button>
            {typed.data && <code style={{ wordBreak: 'break-all' }}>{typed.data}</code>}
            <button style={btn} onClick={() => siwe.signIn({ statement: 'Sign in to the qora example' })}>
              Sign-In with Ethereum
            </button>
            {siwe.data && <span>SIWE verified locally: {String(siwe.data.valid)}</span>}
            {(sign.error || typed.error || siwe.error) && <span style={{ color: '#e5484d' }}>{(sign.error ?? typed.error ?? siwe.error)!.message}</span>}
          </section>

          <section style={card}>
            <b>Send 0 ETH (test transaction)</b>
            <input style={btn} placeholder="0x… recipient" value={to} onChange={(e) => setTo(e.target.value)} />
            <button style={btn} disabled={!to} onClick={() => tx.sendTransaction({ to: to as `0x${string}`, value: parseEther('0') })}>
              Send
            </button>
            {tx.data && (
              <span>
                Tx: <code>{tx.data}</code> — {receipt.data ? `mined in block ${receipt.data.blockNumber} (${receipt.data.status})` : 'waiting…'}
              </span>
            )}
            {tx.error && <span style={{ color: '#e5484d' }}>{tx.error.message}</span>}
            <span style={{ opacity: 0.7 }}>EIP-5792 capabilities: {caps.data ? JSON.stringify(caps.data) : caps.error ? 'not supported' : '…'}</span>
          </section>
        </>
      )}
    </main>
  )
}
