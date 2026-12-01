export interface Chain {
  id: number
  name: string
  nativeCurrency: { name: string; symbol: string; decimals: number }
  rpcUrls: { default: { http: readonly string[]; webSocket?: readonly string[] } }
  blockExplorers?: { default: { name: string; url: string } }
  contracts?: Record<string, { address: `0x${string}` }>
  testnet?: boolean
  iconUrl?: string
}

export const defineChain = <const C extends Chain>(chain: C): C => chain

const eth = { name: 'Ether', symbol: 'ETH', decimals: 18 } as const
const ens = {
  ensRegistry: { address: '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e' },
  ensUniversalResolver: { address: '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe' },
} as const
const mc = { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } } as const
const ex = (name: string, url: string) => ({ default: { name, url } })
const rpc = (url: string) => ({ default: { http: [url] } })

export const mainnet = defineChain({
  id: 1,
  name: 'Ethereum',
  nativeCurrency: eth,
  rpcUrls: rpc('https://ethereum-rpc.publicnode.com'),
  blockExplorers: ex('Etherscan', 'https://etherscan.io'),
  contracts: { ...ens, ...mc },
})
export const sepolia = defineChain({
  id: 11155111,
  name: 'Sepolia',
  nativeCurrency: { ...eth, name: 'Sepolia Ether' },
  rpcUrls: rpc('https://sepolia.drpc.org'),
  blockExplorers: ex('Etherscan', 'https://sepolia.etherscan.io'),
  contracts: { ...ens, ...mc },
  testnet: true,
})
export const optimism = defineChain({
  id: 10,
  name: 'OP Mainnet',
  nativeCurrency: eth,
  rpcUrls: rpc('https://mainnet.optimism.io'),
  blockExplorers: ex('Optimism Explorer', 'https://optimistic.etherscan.io'),
  contracts: mc,
})
export const arbitrum = defineChain({
  id: 42161,
  name: 'Arbitrum One',
  nativeCurrency: eth,
  rpcUrls: rpc('https://arb1.arbitrum.io/rpc'),
  blockExplorers: ex('Arbiscan', 'https://arbiscan.io'),
  contracts: mc,
})
export const base = defineChain({
  id: 8453,
  name: 'Base',
  nativeCurrency: eth,
  rpcUrls: rpc('https://mainnet.base.org'),
  blockExplorers: ex('Basescan', 'https://basescan.org'),
  contracts: mc,
})
export const baseSepolia = defineChain({
  id: 84532,
  name: 'Base Sepolia',
  nativeCurrency: eth,
  rpcUrls: rpc('https://sepolia.base.org'),
  blockExplorers: ex('Basescan', 'https://sepolia.basescan.org'),
  contracts: mc,
  testnet: true,
})
export const polygon = defineChain({
  id: 137,
  name: 'Polygon',
  nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 },
  rpcUrls: rpc('https://polygon-rpc.com'),
  blockExplorers: ex('PolygonScan', 'https://polygonscan.com'),
  contracts: mc,
})
export const bsc = defineChain({
  id: 56,
  name: 'BNB Smart Chain',
  nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
  rpcUrls: rpc('https://bsc-dataseed.bnbchain.org'),
  blockExplorers: ex('BscScan', 'https://bscscan.com'),
  contracts: mc,
})
export const avalanche = defineChain({
  id: 43114,
  name: 'Avalanche',
  nativeCurrency: { name: 'Avalanche', symbol: 'AVAX', decimals: 18 },
  rpcUrls: rpc('https://api.avax.network/ext/bc/C/rpc'),
  blockExplorers: ex('SnowTrace', 'https://snowtrace.io'),
  contracts: mc,
})
export const gnosis = defineChain({
  id: 100,
  name: 'Gnosis',
  nativeCurrency: { name: 'xDAI', symbol: 'XDAI', decimals: 18 },
  rpcUrls: rpc('https://rpc.gnosischain.com'),
  blockExplorers: ex('Gnosisscan', 'https://gnosisscan.io'),
  contracts: mc,
})
export const zksync = defineChain({
  id: 324,
  name: 'ZKsync Era',
  nativeCurrency: eth,
  rpcUrls: rpc('https://mainnet.era.zksync.io'),
  blockExplorers: ex('Etherscan', 'https://era.zksync.network'),
  contracts: mc,
})
export const linea = defineChain({
  id: 59144,
  name: 'Linea',
  nativeCurrency: eth,
  rpcUrls: rpc('https://rpc.linea.build'),
  blockExplorers: ex('Etherscan', 'https://lineascan.build'),
  contracts: mc,
})
export const scroll = defineChain({
  id: 534352,
  name: 'Scroll',
  nativeCurrency: eth,
  rpcUrls: rpc('https://rpc.scroll.io'),
  blockExplorers: ex('Scrollscan', 'https://scrollscan.com'),
  contracts: mc,
})
export const celo = defineChain({
  id: 42220,
  name: 'Celo',
  nativeCurrency: { name: 'CELO', symbol: 'CELO', decimals: 18 },
  rpcUrls: rpc('https://forno.celo.org'),
  blockExplorers: ex('Celo Explorer', 'https://celoscan.io'),
  contracts: mc,
})

export const chains = { mainnet, sepolia, optimism, arbitrum, base, baseSepolia, polygon, bsc, avalanche, gnosis, zksync, linea, scroll, celo }

/** EIP-3085 wallet_addEthereumChain parameter for a chain. */
export function toAddEthereumChainParameter(chain: Chain) {
  return {
    chainId: '0x' + chain.id.toString(16),
    chainName: chain.name,
    nativeCurrency: chain.nativeCurrency,
    rpcUrls: [...chain.rpcUrls.default.http],
    blockExplorerUrls: chain.blockExplorers ? [chain.blockExplorers.default.url] : undefined,
    iconUrls: chain.iconUrl ? [chain.iconUrl] : undefined,
  }
}
