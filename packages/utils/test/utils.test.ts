import { describe, expect, it } from 'vitest'
import { secp256k1 } from '@noble/curves/secp256k1.js'
import {
  keccak256,
  getAddress,
  isAddress,
  parseEther,
  formatEther,
  parseUnits,
  formatUnits,
  encodeFunctionData,
  encodeAbiParameters,
  decodeAbiParameters,
  toFunctionSelector,
  parseAbiItem,
  decodeFunctionResult,
  encodeType,
  hashTypedData,
  hashDomain,
  namehash,
  hashMessage,
  recoverMessageAddress,
  publicKeyToAddress,
  bytesToHex,
  hexToBytes,
  numberToHex,
  hexToBigInt,
  createSiweMessage,
  parseSiweMessage,
  validateSiweMessage,
  decodeErrorResult,
  encodePacked,
  stringToHex,
  parseAbi,
  toHex,
} from '@qora/utils'

describe('hex & hash', () => {
  it('keccak256 known vectors', () => {
    expect(keccak256('0x')).toBe('0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470')
    expect(keccak256(stringToHex('hello'))).toBe('0x1c8aff950685c2ed4bc3174f3472287b56d9517b9c948127319a09a7a36deac8')
  })
  it('hex round trips and signed numbers', () => {
    expect(bytesToHex(hexToBytes('0xdeadbeef'))).toBe('0xdeadbeef')
    expect(numberToHex(-1, { size: 1, signed: true })).toBe('0xff')
    expect(hexToBigInt('0xff', { signed: true })).toBe(-1n)
    expect(toHex(255)).toBe('0xff')
  })
})

describe('EIP-55', () => {
  const vectors = [
    '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
    '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
    '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
    '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb',
  ]
  it.each(vectors)('%s', (a) => {
    expect(getAddress(a.toLowerCase())).toBe(a)
    expect(isAddress(a)).toBe(true)
  })
  it('rejects bad checksum', () => expect(isAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD')).toBe(false))
})

describe('units', () => {
  it('parses & formats', () => {
    expect(parseEther('1.5')).toBe(1500000000000000000n)
    expect(formatEther(1500000000000000000n)).toBe('1.5')
    expect(parseUnits('0.000001', 6)).toBe(1n)
    expect(formatUnits(123456789n, 6)).toBe('123.456789')
    expect(formatUnits(-5n, 2)).toBe('-0.05')
  })
})

describe('ABI', () => {
  it('selectors', () => {
    expect(toFunctionSelector('transfer(address,uint256)')).toBe('0xa9059cbb')
    expect(toFunctionSelector('balanceOf(address)')).toBe('0x70a08231')
  })
  it('solidity docs example f(uint256,uint32[],bytes10,bytes)', () => {
    const abi = [parseAbiItem('function f(uint256 a, uint32[] b, bytes10 c, bytes d)')]
    const data = encodeFunctionData({ abi, functionName: 'f', args: [0x123n, [0x456n, 0x789n], stringToHex('1234567890'), stringToHex('Hello, world!')] })
    expect(data).toBe(
      '0x8be65246' +
        '0000000000000000000000000000000000000000000000000000000000000123' +
        '0000000000000000000000000000000000000000000000000000000000000080' +
        '3132333435363738393000000000000000000000000000000000000000000000' +
        '00000000000000000000000000000000000000000000000000000000000000e0' +
        '0000000000000000000000000000000000000000000000000000000000000002' +
        '0000000000000000000000000000000000000000000000000000000000000456' +
        '0000000000000000000000000000000000000000000000000000000000000789' +
        '000000000000000000000000000000000000000000000000000000000000000d' +
        '48656c6c6f2c20776f726c642100000000000000000000000000000000000000',
    )
  })
  it('round-trips nested tuples and arrays', () => {
    const params = [
      {
        type: 'tuple[]',
        components: [
          { name: 'to', type: 'address' },
          { name: 'amount', type: 'int128' },
          { name: 'memo', type: 'string' },
        ],
      },
      { type: 'bool' },
      { type: 'bytes32[2]' },
    ]
    const values = [[{ to: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', amount: -42n, memo: 'hi ✓' }], true, ['0x' + '11'.repeat(32), '0x' + '22'.repeat(32)]]
    expect(decodeAbiParameters(params, encodeAbiParameters(params, values))).toEqual(values)
  })
  it('decodes function results and revert strings', () => {
    const abi = parseAbi(['function balanceOf(address) view returns (uint256)'])
    expect(decodeFunctionResult({ abi, functionName: 'balanceOf', data: encodeAbiParameters([{ type: 'uint256' }], [7n]) })).toBe(7n)
    const revert = ('0x08c379a0' + encodeAbiParameters([{ type: 'string' }], ['nope']).slice(2)) as `0x${string}`
    expect(decodeErrorResult({ data: revert })).toEqual({ errorName: 'Error', args: ['nope'] })
  })
  it('encodePacked', () => {
    expect(encodePacked(['uint8', 'string', 'bool'], [1, 'a', true])).toBe('0x016101')
  })
})

describe('EIP-712 (spec Mail example)', () => {
  const td = {
    domain: { name: 'Ether Mail', version: '1', chainId: 1, verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC' as const },
    types: {
      Person: [
        { name: 'name', type: 'string' },
        { name: 'wallet', type: 'address' },
      ],
      Mail: [
        { name: 'from', type: 'Person' },
        { name: 'to', type: 'Person' },
        { name: 'contents', type: 'string' },
      ],
    },
    primaryType: 'Mail',
    message: {
      from: { name: 'Cow', wallet: '0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826' },
      to: { name: 'Bob', wallet: '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB' },
      contents: 'Hello, Bob!',
    },
  }
  it('encodeType', () => expect(encodeType('Mail', td.types)).toBe('Mail(Person from,Person to,string contents)Person(string name,address wallet)'))
  it('domain separator', () => expect(hashDomain(td.domain)).toBe('0xf2cee375fa42b42143804025fc449deafd50cc031ca257e0b194a650a912090f'))
  it('signing hash', () => expect(hashTypedData(td)).toBe('0xbe609aee343fb3c4b28e1df9e632fca64fcfaede20f02e86244efddf30957bd2'))
})

describe('ENS', () => {
  it('namehash', () => {
    expect(namehash('')).toBe('0x' + '00'.repeat(32))
    expect(namehash('eth')).toBe('0x93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae')
    expect(namehash('foo.eth')).toBe('0xde9b09fd7c5f901e23a3f19fecc54828e9c848539801e86591bd9801b019f84f')
  })
})

describe('signatures', () => {
  it('recovers personal_sign signer', () => {
    const priv = hexToBytes('0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318')
    const expected = publicKeyToAddress(secp256k1.getPublicKey(priv, false))
    expect(expected).toBe('0x2c7536E3605D9C16a7a3D7b1898e529396a65c23')
    const hash = hashMessage('hello qora')
    const sig = secp256k1.sign(hexToBytes(hash), priv, { prehash: false, format: 'recovered' })
    const rsv = bytesToHex(new Uint8Array([...sig.subarray(1), sig[0]! + 27]))
    expect(recoverMessageAddress({ message: 'hello qora', signature: rsv })).toBe(expected)
  })
})

describe('SIWE (EIP-4361)', () => {
  it('creates, parses and validates', () => {
    const m = {
      domain: 'example.com',
      address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' as const,
      statement: 'Sign in to qora',
      uri: 'https://example.com',
      chainId: 1,
      nonce: 'abcdef1234',
      issuedAt: new Date('2026-01-01T00:00:00.000Z'),
      expirationTime: new Date('2030-01-01T00:00:00.000Z'),
      resources: ['ipfs://x', 'https://y'],
      version: '1' as const,
    }
    const text = createSiweMessage(m)
    expect(text.split('\n')[0]).toBe('example.com wants you to sign in with your Ethereum account:')
    expect(parseSiweMessage(text)).toEqual(m)
    expect(validateSiweMessage(m, { domain: 'example.com', nonce: 'abcdef1234', time: new Date('2027-01-01') })).toBe(true)
    expect(validateSiweMessage(m, { time: new Date('2031-01-01') })).toBe(false)
  })
})
