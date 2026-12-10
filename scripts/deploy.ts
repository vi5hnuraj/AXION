/**
 * Deploy AevumPay to QDay Aevum Testnet (chain 44005) and enroll the agent.
 *
 *   cp .env.example .env.local      # fill DEPLOYER_PRIVATE_KEY, AGENT_ADDRESS
 *   npm run deploy:aevum
 *
 * Needs funded tQDAY (gas) and tUSD8 on the deployer key.
 * Faucet: https://faucet.qday.info/en
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatUnits,
  http,
  parseAbi,
  parseUnits,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const AEVUM = defineChain({
  id: 44005,
  name: 'QDay Aevum Testnet',
  nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
  rpcUrls: { default: { http: [process.env.AEVUM_RPC_URL ?? 'https://rpc-test.qday.info'] } },
  blockExplorers: { default: { name: 'Aevum Explorer', url: 'https://explorer-test.qday.info' } },
  testnet: true,
});

const TUSD8: Address = '0x456569838f1d43009A91ebA4263147Afd7233483';
const root = path.resolve(import.meta.dirname, '..');

function artifact(rel: string) {
  const file = path.join(root, 'evm', 'artifacts', 'contracts', rel);
  return JSON.parse(readFileSync(file, 'utf8')) as { abi: unknown[]; bytecode: Hex };
}

const erc20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
  'function decimals() view returns (uint8)',
]);

async function main() {
  const key = process.env.DEPLOYER_PRIVATE_KEY as Hex | undefined;
  if (!key) throw new Error('DEPLOYER_PRIVATE_KEY is not set');
  const account = privateKeyToAccount(key);
  const transport = http(process.env.AEVUM_RPC_URL ?? 'https://rpc-test.qday.info');
  const publicClient = createPublicClient({ chain: AEVUM, transport });
  const wallet = createWalletClient({ account, chain: AEVUM, transport });

  const gas = await publicClient.getBalance({ address: account.address });
  const tusd = await publicClient.readContract({ address: TUSD8, abi: erc20, functionName: 'balanceOf', args: [account.address] });
  console.log(`deployer ${account.address}`);
  console.log(`gas      ${formatUnits(gas, 18)} tQDAY`);
  console.log(`tUSD8    ${formatUnits(tusd, 6)}`);
  if (gas === 0n) throw new Error('No tQDAY for gas. Claim at https://faucet.qday.info/en');

  const treasury = (process.env.TREASURY_ADDRESS as Address | undefined) ?? account.address;
  const operator = (process.env.OPERATOR_ADDRESS as Address | undefined) ?? account.address;

  const payAbi = artifact('AevumPay.sol/AevumPay.json');
  const hash = await wallet.deployContract({
    abi: payAbi.abi as never,
    bytecode: payAbi.bytecode,
    args: [TUSD8, treasury, operator],
  });
  console.log(`deploy tx https://explorer-test.qday.info/tx/${hash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (!receipt.contractAddress) throw new Error('Deployment failed');
  console.log(`AevumPay  ${receipt.contractAddress}`);

  const agent = process.env.AGENT_ADDRESS as Address | undefined;
  if (agent) {
    const perOrder = parseUnits(process.env.AGENT_PER_ORDER_USD ?? '1', 6);
    const daily = parseUnits(process.env.AGENT_DAILY_USD ?? '5', 6);
    const enroll = await wallet.writeContract({
      address: receipt.contractAddress,
      abi: payAbi.abi as never,
      functionName: 'setAgentLimit',
      args: [agent, perOrder, daily],
    });
    await publicClient.waitForTransactionReceipt({ hash: enroll });
    console.log(`enrolled  ${agent}  perOrder ${formatUnits(perOrder, 6)}  daily ${formatUnits(daily, 6)}`);
    console.log(`enroll tx https://explorer-test.qday.info/tx/${enroll}`);
  }

  console.log('\nAdd to your .env.local and the web app:');
  console.log(`AEVUM_PAY_ADDRESS=${receipt.contractAddress}`);
}

main().catch((err) => {
  console.error(err.shortMessage ?? err.message);
  process.exit(1);
});
