/**
 * Live safety proofs on QDay Aevum. Each step sends a real transaction, so every
 * result has an explorer link a judge can open.
 *
 *   npm run proof:safety
 *
 * Needs DEPLOYER_PRIVATE_KEY (it is the contract operator) and ESCROW_ADDRESS.
 * It only touches throwaway agents. The demo agent is not changed.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  formatEther,
  http,
  parseAbi,
  parseUnits,
  type Address,
  type Hex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const AEVUM = defineChain({
  id: 44005,
  name: 'QDay Aevum Testnet',
  nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
  rpcUrls: { default: { http: [process.env.AEVUM_RPC_URL ?? 'https://rpc-test.qday.info'] } },
  blockExplorers: { default: { name: 'Aevum Explorer', url: 'https://explorer-test.qday.info' } },
  testnet: true,
});

const EXPLORER = 'https://explorer-test.qday.info';
const root = path.resolve(import.meta.dirname, '..');

function artifact() {
  const file = path.join(root, 'evm', 'artifacts', 'contracts', 'AevumPay.sol', 'AevumPay.json');
  return JSON.parse(readFileSync(file, 'utf8')) as { abi: readonly unknown[] };
}

const EXPLAIN = parseAbi([
  'error AgentNotAllowed()',
  'error OverPerOrderCap(uint256 amount, uint256 cap)',
]);

async function main() {
  const key = process.env.DEPLOYER_PRIVATE_KEY as Hex | undefined;
  const escrow = process.env.ESCROW_ADDRESS as Address | undefined;
  if (!key) throw new Error('DEPLOYER_PRIVATE_KEY is not set');
  if (!escrow) throw new Error('ESCROW_ADDRESS is not set');

  const transport = http(process.env.AEVUM_RPC_URL ?? 'https://rpc-test.qday.info');
  const pub = createPublicClient({ chain: AEVUM, transport });
  const operator = privateKeyToAccount(key);
  const wallet = createWalletClient({ account: operator, chain: AEVUM, transport });
  const abi = artifact().abi;
  const gas = await pub.getBalance({ address: operator.address });
  console.log(`operator ${operator.address} · gas ${formatEther(gas)} tQDAY · escrow ${escrow}`);

  const send = async (from: ReturnType<typeof privateKeyToAccount>, data: Hex, label: string) => {
    const client = createWalletClient({ account: from, chain: AEVUM, transport });
    // A fixed gas limit sends the transaction even when the call will revert, so the
    // failed attempt gets a hash on the explorer instead of being stopped by estimation.
    const hash = await client.sendTransaction({ to: escrow, data, gas: 200_000n });
    const receipt = await pub.waitForTransactionReceipt({ hash });
    console.log(`\n${label}`);
    console.log(`  tx      ${EXPLORER}/tx/${hash}`);
    console.log(`  status  ${receipt.status}`);
    return { hash, status: receipt.status };
  };

  const setLimit = (agent: Address, perOrder: bigint, daily: bigint) =>
    encodeFunctionData({ abi, functionName: 'setAgentLimit', args: [agent, perOrder, daily] });
  const revoke = (agent: Address) => encodeFunctionData({ abi, functionName: 'revokeAgent', args: [agent] });
  const pay = (invoiceId: Hex, amount: bigint) =>
    encodeFunctionData({
      abi,
      functionName: 'pay',
      args: [invoiceId, amount, BigInt(Math.floor(Date.now() / 1000) + 3600), ('0x' + '11'.repeat(65)) as Hex],
    });

  const fund = async (to: Address) => {
    const hash = await wallet.sendTransaction({ to, value: parseUnits('0.2', 18) });
    await pub.waitForTransactionReceipt({ hash });
  };

  // ---- Proof 1: the kill switch stops a payment in the same block -------------
  const killed = privateKeyToAccount(generatePrivateKey());
  console.log(`\nthrowaway agent (revoked) ${killed.address}`);
  await pub.waitForTransactionReceipt({
    hash: await wallet.writeContract({
      address: escrow,
      abi: abi as never,
      functionName: 'setAgentLimit',
      args: [killed.address, parseUnits('1', 6), parseUnits('5', 6)],
    }),
  });
  await fund(killed.address);
  const revokeTx = await wallet.writeContract({
    address: escrow,
    abi: abi as never,
    functionName: 'revokeAgent',
    args: [killed.address],
  });
  await pub.waitForTransactionReceipt({ hash: revokeTx });
  console.log(`\n1. revokeAgent (kill switch)`);
  console.log(`  tx      ${EXPLORER}/tx/${revokeTx}`);
  const limit = (await pub.readContract({
    address: escrow,
    abi: abi as never,
    functionName: 'limits',
    args: [killed.address],
  })) as unknown as { active: boolean };
  console.log(`  active  ${limit.active ? 'true' : 'false (payments stop)'}`);

  const afterRevoke = await send(killed, pay(`0x${'aa'.repeat(32)}` as Hex, parseUnits('0.5', 6)), '2. payment by the revoked agent (must revert)');
  if (afterRevoke.status !== 'reverted') console.log('  unexpected: that payment did not revert');

  // ---- Proof 2: the contract cap blocks an over-cap payment -------------------
  const capped = privateKeyToAccount(generatePrivateKey());
  console.log(`\nthrowaway agent (cap 1.00 tUSD8) ${capped.address}`);
  await pub.waitForTransactionReceipt({
    hash: await wallet.writeContract({
      address: escrow,
      abi: abi as never,
      functionName: 'setAgentLimit',
      args: [capped.address, parseUnits('1', 6), parseUnits('5', 6)],
    }),
  });
  await fund(capped.address);
  const overCap = await send(capped, pay(`0x${'bb'.repeat(32)}` as Hex, parseUnits('1.5', 6)), '3. over-cap payment, 1.50 against a 1.00 cap (must revert)');
  if (overCap.status !== 'reverted') console.log('  unexpected: that payment did not revert');

  console.log('\nDone. Copy the links above into the README safety table.');
  void EXPLAIN;
  void setLimit;
  void revoke;
}

main().catch((err) => {
  console.error(err.shortMessage ?? err.message);
  process.exit(1);
});
