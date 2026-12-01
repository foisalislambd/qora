import { describe, expect, it } from 'vitest'
import {
  keccak256,
  toRlp,
  fromRlp,
  privateKeyToAccount,
  recoverAuthorizationAddress,
  verifyAuthorization,
  hashAuthorization,
  getDelegation,
  isDelegated,
  recoverMessageAddress,
  decodeFunctionData,
  parseAbi,
  type Hex,
  type Transport,
} from '@qora/utils'
import {
  getUserOperationHash,
  entryPoint06Address,
  entryPoint07Address,
  entryPoint08Address,
  toPackedUserOperation,
  fromPackedUserOperation,
  serializeTransactionEip7702,
  signTransactionEip7702,
  toSimpleSmartAccount,
  toSimple7702SmartAccount,
  createBundlerClient,
  createPaymasterClient,
  sendUserOperation,
  formatUserOperationRequest,
  prepareAuthorization,
  type UserOperation,
} from '@qora/smart-account'

// Vectors cross-checked against viem 2.x (account-abstraction / accounts) — see scripts in CONTRIBUTING.md.
const base = {
  sender: '0x1234567890123456789012345678901234567890',
  nonce: 7n,
  callData: '0xb61d27f6000000',
  callGasLimit: 100000n,
  verificationGasLimit: 200000n,
  preVerificationGas: 50000n,
  maxFeePerGas: 3000000000n,
  maxPriorityFeePerGas: 1000000000n,
  signature: '0x',
} as const satisfies Partial<UserOperation>
const v7: UserOperation = {
  ...base,
  factory: '0x91E60e0613810449d098b0b5Ec8b51A0FE8c8985',
  factoryData: '0x5fbfb9cf00',
  paymaster: '0x0000000000000039cd5e8aE05257CE51C473ddd1',
  paymasterVerificationGasLimit: 30000n,
  paymasterPostOpGasLimit: 10000n,
  paymasterData: '0xabcd',
}
const PK = '0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318' as const

describe('ERC-4337 userOpHash', () => {
  it('v0.6', () => {
    expect(
      getUserOperationHash({
        userOperation: { ...base, initCode: '0x9406cc6185a346906296840746125a0e449764545fbfb9cf0000', paymasterAndData: '0x' },
        entryPointAddress: entryPoint06Address,
        entryPointVersion: '0.6',
        chainId: 1,
      }),
    ).toBe('0x387eedbc328feeed35de0a4f7f9d284c24cd1cd49adf182e8a2d05014328aae1')
  })
  it('v0.7 (factory + paymaster, and bare)', () => {
    expect(getUserOperationHash({ userOperation: v7, entryPointAddress: entryPoint07Address, entryPointVersion: '0.7', chainId: 8453 })).toBe(
      '0x29c3c074c7ad90092172123ed8c89972a142083dfc759dc89b97c506676363c0',
    )
    expect(getUserOperationHash({ userOperation: { ...base }, entryPointVersion: '0.7', chainId: 1 })).toBe(
      '0xbf9fce2a5c53cf7c5921941d501e76d36c1d83d40f0606f7dfcc2dd634039fc3',
    )
  })
  it('v0.8 EIP-712 and EIP-7702 initCode substitution', () => {
    expect(getUserOperationHash({ userOperation: v7, entryPointAddress: entryPoint08Address, entryPointVersion: '0.8', chainId: 8453 })).toBe(
      '0xa17f4778aa14a1edc8ab1025bfd8efe007df577cf31b9931c22ea357414ea7cd',
    )
    expect(
      getUserOperationHash({
        userOperation: {
          ...base,
          factory: '0x7702',
          factoryData: '0x',
          authorization: { address: '0xe6Cae83BdE06E4c305530e199D7217f42808555B', chainId: 1, nonce: 0, r: '0x01', s: '0x02', yParity: 0 },
        },
        entryPointVersion: '0.8',
        chainId: 1,
      }),
    ).toBe('0xd02cfca44c345dc137919a99fdea0170a5e8e0fce2c941c75e1d70a2000ae396')
  })
  it('pack ↔ unpack round-trip and RPC formatting', () => {
    const back = fromPackedUserOperation(toPackedUserOperation(v7))
    expect(back).toMatchObject({
      factory: v7.factory,
      paymasterVerificationGasLimit: 30000n,
      callGasLimit: 100000n,
      maxFeePerGas: 3000000000n,
      paymasterData: '0xabcd',
    })
    const rpc = formatUserOperationRequest({
      ...base,
      factory: '0x7702',
      authorization: { address: '0xe6Cae83BdE06E4c305530e199D7217f42808555B', chainId: 1, nonce: 3, r: '0x01', s: '0x02', yParity: 1 },
    })
    expect(rpc).toMatchObject({
      nonce: '0x7',
      factory: '0x7702000000000000000000000000000000000000',
      eip7702Auth: { nonce: '0x3', yParity: '0x1', chainId: '0x1' },
    })
  })
})

describe('RLP', () => {
  it('matches reference encodings and round-trips', () => {
    expect(toRlp([])).toBe('0xc0')
    expect(toRlp('0x')).toBe('0x80')
    expect(toRlp('0x7f')).toBe('0x7f')
    expect(toRlp('0x80')).toBe('0x8180')
    expect(keccak256(toRlp(['0x01', ['0x02', `0x${'ab'.repeat(60)}`]]))).toBe('0xc738a545fdcbae0c735666736aa8f076e1108458e725f65c24cde2968dfafe61')
    const big = `0x${'cd'.repeat(1100)}` as Hex
    expect(keccak256(toRlp(big))).toBe('0xbd42b92e4fa3b22047111172171d68e3ea792355bacc02d047d1fe8bd8e69eca')
    expect(fromRlp(toRlp(['0x01', ['0x02', big], []]))).toEqual(['0x01', ['0x02', big], []])
  })
})

describe('EIP-7702', () => {
  const acct = privateKeyToAccount(PK)
  it('authorization hash, sign, recover (matches viem)', async () => {
    expect(hashAuthorization({ chainId: 1, address: '0xe6Cae83BdE06E4c305530e199D7217f42808555B', nonce: 5 })).toBe(
      '0xc49c205af23a1a6c5b833beb81302232e94e62cc06988e12a35192e437ba3c76',
    )
    expect(hashAuthorization({ chainId: 0, address: '0x0000000000000000000000000000000000000000', nonce: 0 })).toBe(
      '0x47a11722d19dd800b7c679d90322b58f77db7465a9e9d3442aadfcade4121b7d',
    )
    const auth = await acct.signAuthorization({ chainId: 1, address: '0xe6Cae83BdE06E4c305530e199D7217f42808555B', nonce: 5 })
    expect(auth).toMatchObject({
      r: '0xecb9aa5b8766084467e35294cacb5e0c698a5045165ab38180b831580797c73a',
      s: '0x6c1c7e0328a99c20039a4ed55ec640906f4c62f6dc471ebfb2dbbf1c548856ed',
      yParity: 1,
    })
    expect(recoverAuthorizationAddress(auth)).toBe(acct.address)
    expect(verifyAuthorization({ authorization: { ...auth, nonce: 6 }, address: acct.address })).toBe(false)
  })
  it('type-4 transaction serialisation + signing (matches viem)', async () => {
    const auth = await acct.signAuthorization({ chainId: 1, address: '0xe6Cae83BdE06E4c305530e199D7217f42808555B', nonce: 5 })
    const tx = {
      chainId: 1,
      nonce: 4,
      maxPriorityFeePerGas: 1000000000n,
      maxFeePerGas: 30000000000n,
      gas: 100000n,
      to: acct.address,
      data: '0x1234' as Hex,
      authorizationList: [auth],
    }
    expect(serializeTransactionEip7702(tx)).toBe(
      '0x04f8890104843b9aca008506fc23ac00830186a0942c7536e3605d9c16a7a3d7b1898e529396a65c2380821234c0f85cf85a0194e6cae83bde06e4c305530e199d7217f42808555b0501a0ecb9aa5b8766084467e35294cacb5e0c698a5045165ab38180b831580797c73aa06c1c7e0328a99c20039a4ed55ec640906f4c62f6dc471ebfb2dbbf1c548856ed',
    )
    expect(await signTransactionEip7702(acct, tx)).toBe(
      '0x04f8cc0104843b9aca008506fc23ac00830186a0942c7536e3605d9c16a7a3d7b1898e529396a65c2380821234c0f85cf85a0194e6cae83bde06e4c305530e199d7217f42808555b0501a0ecb9aa5b8766084467e35294cacb5e0c698a5045165ab38180b831580797c73aa06c1c7e0328a99c20039a4ed55ec640906f4c62f6dc471ebfb2dbbf1c548856ed01a0daabe7619f1aa9a27d041d9c3ea7e47b91a9d1f7999088e340189372ab8fd16ea0134534727a00b15066e5272b7ef51488f1b630dd2059710f3a964adb3e4cb1a6',
    )
  })
  it('local account signMessage matches viem; delegation designator parsing', async () => {
    expect(acct.address).toBe('0x2c7536E3605D9C16a7a3D7b1898e529396a65c23')
    expect(await acct.signMessage({ message: 'hello qora' })).toBe(
      '0x8863b564c1603cc0c4977ce712e1925aabf474690ac854a9cdf2bf8a414a7ccd29a37a30e8695aba94b4828b447b330ad7029bccacecfd1d21451d8523b5193e1c',
    )
    expect(getDelegation('0xef0100e6cae83bde06e4c305530e199d7217f42808555b')).toBe('0xe6Cae83BdE06E4c305530e199D7217f42808555B')
    expect(isDelegated('0x6080')).toBe(false)
  })
})

/** In-memory chain + bundler + paymaster to exercise the full send pipeline. */
function mockEnv(opts: { code?: Hex } = {}) {
  const calls: { method: string; params: unknown[] }[] = []
  const handle = async (method: string, params: unknown[]): Promise<unknown> => {
    calls.push({ method, params })
    switch (method) {
      case 'eth_chainId':
        return '0x2105'
      case 'eth_call': {
        const { data } = params[0] as { data: Hex }
        if (data.startsWith('0x8cb84e18')) return `0x000000000000000000000000${'ab'.repeat(20)}` // getAddress(owner,salt)
        if (data.startsWith('0x35567e1a')) return `0x${'0'.repeat(63)}3` // getNonce
        throw new Error(`unexpected call ${data.slice(0, 10)}`)
      }
      case 'eth_getCode':
        return opts.code ?? '0x'
      case 'eth_getTransactionCount':
        return '0x9'
      case 'eth_maxPriorityFeePerGas':
        return '0x3b9aca00'
      case 'eth_getBlockByNumber':
        return { baseFeePerGas: '0x77359400' }
      case 'eth_estimateUserOperationGas':
        return {
          preVerificationGas: '0xc350',
          verificationGasLimit: '0x30d40',
          callGasLimit: '0x186a0',
          paymasterVerificationGasLimit: '0x7530',
          paymasterPostOpGasLimit: '0x0',
        }
      case 'pm_getPaymasterStubData':
        return { paymaster: '0x0000000000000039cd5e8aE05257CE51C473ddd1', paymasterData: '0x00', paymasterPostOpGasLimit: '0x1' }
      case 'pm_getPaymasterData':
        return { paymaster: '0x0000000000000039cd5e8aE05257CE51C473ddd1', paymasterData: '0xfeed' }
      case 'eth_sendUserOperation':
        return `0x${'11'.repeat(32)}`
      case 'eth_getUserOperationReceipt':
        return {
          userOpHash: `0x${'11'.repeat(32)}`,
          success: true,
          nonce: '0x3',
          actualGasCost: '0x10',
          actualGasUsed: '0x20',
          logs: [],
          receipt: { transactionHash: `0x${'22'.repeat(32)}`, blockNumber: '0x10', status: '0x1' },
        }
    }
    throw new Error(`unexpected ${method}`)
  }
  const t: Transport = { request: (async (a: { method: string; params?: unknown }) => handle(a.method, (a.params ?? []) as unknown[])) as Transport['request'] }
  return { t, calls }
}

describe('send pipeline (mock bundler + ERC-7677 paymaster)', () => {
  it('SimpleAccount v0.7: counterfactual deploy, sponsored, signed with EIP-191 over userOpHash', async () => {
    const { t, calls } = mockEnv()
    const owner = privateKeyToAccount(PK)
    const account = await toSimpleSmartAccount({ client: t, owner })
    expect(account.address.toLowerCase()).toBe(`0x${'ab'.repeat(20)}`)
    const bundler = createBundlerClient({ transport: t })
    const paymaster = createPaymasterClient({ transport: t, context: { policyId: 'test' } })
    const res = await sendUserOperation({
      account,
      bundler,
      paymaster,
      calls: [
        { to: owner.address, value: 1n },
        { to: owner.address, data: '0x' },
      ],
    })
    const op = res.userOperation
    expect(op.nonce).toBe(3n)
    expect(op.factory).toBe('0x91E60e0613810449d098b0b5Ec8b51A0FE8c8985')
    expect(op.paymasterData).toBe('0xfeed')
    expect(op.callGasLimit).toBe(110000n) // +10% buffer
    expect(op.maxFeePerGas).toBe(2n * 2000000000n + 1000000000n)
    const { functionName } = decodeFunctionData({ abi: parseAbi(['function executeBatch(address[] dest, uint256[] value, bytes[] func)']), data: op.callData })
    expect(functionName).toBe('executeBatch')
    const hash = getUserOperationHash({ userOperation: op, entryPointVersion: '0.7', chainId: 8453 })
    expect(recoverMessageAddress({ message: { raw: hash }, signature: op.signature })).toBe(owner.address)
    const sent = calls.find((c) => c.method === 'eth_sendUserOperation')!
    expect(sent.params[1]).toBe(entryPoint07Address)
    expect((sent.params[0] as Record<string, string>).paymasterData).toBe('0xfeed')
    expect(calls.find((c) => c.method === 'pm_getPaymasterData')!.params[3] as object).toEqual({ policyId: 'test' })
    const receipt = await res.wait({ pollingInterval: 1 })
    expect(receipt.success).toBe(true)
    expect(receipt.receipt.blockNumber).toBe(16n)
  })

  it('Simple7702Account v0.8: attaches a signed authorization on first use, raw-hash signature', async () => {
    const { t, calls } = mockEnv()
    const owner = privateKeyToAccount(PK)
    const account = await toSimple7702SmartAccount({ client: t, owner })
    expect(account.address).toBe(owner.address)
    const bundler = createBundlerClient({ transport: t, entryPointVersion: '0.8' })
    const { userOperation: op } = await sendUserOperation({ account, bundler, calls: [{ to: owner.address, value: 5n }] })
    expect(op.factory).toBe('0x7702')
    expect(op.authorization).toMatchObject({ chainId: 8453, nonce: 9n, address: '0xe6Cae83BdE06E4c305530e199D7217f42808555B' })
    expect(recoverAuthorizationAddress(op.authorization!)).toBe(owner.address)
    const sent = calls.find((c) => c.method === 'eth_sendUserOperation')!.params[0] as Record<string, unknown>
    expect(sent.eip7702Auth).toBeDefined()
    expect(sent.factory).toBe('0x7702000000000000000000000000000000000000')
    const { recoverAddress } = await import('@qora/utils')
    const hash = getUserOperationHash({ userOperation: op, entryPointVersion: '0.8', chainId: 8453 })
    expect(recoverAddress({ hash, signature: op.signature })).toBe(owner.address)
  })

  it('Simple7702Account already delegated: no authorization or factory', async () => {
    const { t } = mockEnv({ code: '0xef0100e6cae83bde06e4c305530e199d7217f42808555b' })
    const owner = privateKeyToAccount(PK)
    const account = await toSimple7702SmartAccount({ client: t, owner })
    const { userOperation: op } = await sendUserOperation({
      account,
      bundler: createBundlerClient({ transport: t, entryPointVersion: '0.8' }),
      calls: [{ to: owner.address }],
    })
    expect(op.authorization).toBeUndefined()
    expect(op.factory).toBeUndefined()
  })

  it('prepareAuthorization: self-executed nonce is +1', async () => {
    const { t } = mockEnv()
    expect(
      await prepareAuthorization({
        client: t,
        authority: privateKeyToAccount(PK).address,
        contractAddress: '0xe6Cae83BdE06E4c305530e199D7217f42808555B',
        executor: 'self',
      }),
    ).toEqual({ chainId: 8453, address: '0xe6Cae83BdE06E4c305530e199D7217f42808555B', nonce: 10n })
  })

  it('rejects an entry-point mismatch', async () => {
    const { t } = mockEnv()
    const account = await toSimpleSmartAccount({ client: t, owner: privateKeyToAccount(PK) })
    await expect(sendUserOperation({ account, bundler: createBundlerClient({ transport: t, entryPointVersion: '0.8' }), calls: [] })).rejects.toThrow(
      /entry point/,
    )
  })
})
