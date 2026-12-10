// One-command local demo: a Hardhat chain with the real escrow contract, in-memory ENS rules,
// the Next dev server, and one card order plus one reward order ready to look at.
//
//   npm run dev:local
//
// Everything stays on this machine: the chain is Hardhat, the card comes from the bundled test
// issuer, and the reward comes from whichever voucher provider .env.local selects.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AxionClient, Payer, PurchaseStore, purchase } from '@axion402/sdk';
import { createPublicClient, createWalletClient, erc20Abi, http, parseEther, type Abi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { hardhat } from 'viem/chains';

const RPC = 'http://127.0.0.1:8545';
const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const SERVICE = 'axion402.local';
const AGENT = 'shopper.axion402.local';

// Hardhat's well-known development accounts. Never use these anywhere else.
const KEYS = {
  deployer: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  operator: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  treasury: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  agent: '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6',
} as const;

const children: ChildProcess[] = [];

function readEnvLocal(): Record<string, string> {
  if (!existsSync('.env.local')) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const m = /^([A-Za-z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function artifact(file: string): { abi: Abi; bytecode: Hex } {
  const path = join('evm', 'artifacts', 'contracts', file);
  if (!existsSync(path)) throw new Error(`Missing ${path}. Run: npm run build -w evm`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

async function rpcUp(): Promise<boolean> {
  try {
    const r = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId' }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

async function startNode(): Promise<void> {
  if (await rpcUp()) {
    console.log(`chain: reusing the node already on ${RPC}`);
    return;
  }
  children.push(
    spawn('npx', ['hardhat', 'node', '--hostname', '127.0.0.1', '--port', '8545'], { cwd: 'evm', stdio: 'ignore', shell: process.platform === 'win32' }),
  );
  for (let i = 0; i < 120; i++) {
    if (await rpcUp()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Hardhat node did not start');
}

async function deployEscrow(): Promise<{ escrow: Hex; usdc: Hex }> {
  const transport = http(RPC);
  const pub = createPublicClient({ chain: hardhat, transport });
  const deployer = createWalletClient({ chain: hardhat, transport, account: privateKeyToAccount(KEYS.deployer) });
  const deploy = async (file: string, args: unknown[]) => {
    const a = artifact(file);
    const hash = await deployer.deployContract({ abi: a.abi, bytecode: a.bytecode, args });
    const receipt = await pub.waitForTransactionReceipt({ hash });
    return receipt.contractAddress as Hex;
  };
  const usdc = await deploy('mocks/TestTUSD8.sol/TestTUSD8.json', []);
  const operator = privateKeyToAccount(KEYS.operator);
  const treasury = privateKeyToAccount(KEYS.treasury).address;
  const escrow = await deploy('AevumPay.sol/AevumPay.json', [usdc, treasury, operator.address]);
  // The contract enforces the caps, so the demo agent is enrolled before anything else runs.
  const operatorWallet = createWalletClient({ chain: hardhat, transport, account: operator });
  await pub.waitForTransactionReceipt({
    hash: await operatorWallet.writeContract({
      address: escrow,
      abi: [
        {
          type: 'function',
          name: 'setAgentLimit',
          stateMutability: 'nonpayable',
          inputs: [
            { name: 'agent', type: 'address' },
            { name: 'perOrder', type: 'uint96' },
            { name: 'daily', type: 'uint96' },
          ],
          outputs: [],
        },
      ] as const,
      functionName: 'setAgentLimit',
      args: [privateKeyToAccount(KEYS.agent).address, 50_000_000n, 500_000_000n],
    }),
  });

  const agent = privateKeyToAccount(KEYS.agent);
  const mintAbi = [
    { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [] },
  ] as const;
  await pub.waitForTransactionReceipt({
    hash: await deployer.writeContract({ address: usdc, abi: mintAbi, functionName: 'mint', args: [agent.address, 1_000_000_000n] }),
  });
  await pub.waitForTransactionReceipt({
    hash: await deployer.sendTransaction({ to: agent.address, value: parseEther('1') }),
  });
  const balance = await pub.readContract({ address: usdc, abi: erc20Abi, functionName: 'balanceOf', args: [agent.address] });
  console.log(`chain: escrow ${escrow}, test USDC ${usdc}, agent holds ${balance / 1_000_000n} USDC`);
  return { escrow, usdc };
}

async function startWeb(escrow: Hex, usdc: Hex): Promise<void> {
  const env = {
    ...process.env,
    ...readEnvLocal(),
    AEVUM_RPC_URL: RPC,
    CHAIN_ID: String(hardhat.id),
    ESCROW_ADDRESS: escrow,
    USDC_ADDRESS: usdc,
    OPERATOR_PRIVATE_KEY: KEYS.operator,
    CONFIRMATIONS: '0',
    SERVICE_ENS_NAME: SERVICE,
    DEMO_AGENT_NAME: AGENT,
    PUBLIC_BASE_URL: BASE,
    ISSUER: 'test',
    ENS_FIXTURE: '1',
    ENS_FIXTURE_AGENT_ADDRESS: privateKeyToAccount(KEYS.agent).address,
  };
  children.push(
    spawn('npx', ['next', 'dev', '--hostname', '127.0.0.1', '--port', String(PORT)], { cwd: 'web', stdio: 'inherit', env, shell: process.platform === 'win32' }),
  );
  for (let i = 0; i < 90; i++) {
    try {
      const r = await fetch(`${BASE}/v1/health`);
      const h = (await r.json()) as { chain_id: number | null };
      if (r.ok && h.chain_id) {
        console.log(`web: ${BASE} (chain ${h.chain_id})`);
        return;
      }
    } catch {
      /* not listening yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('The dev server did not become ready');
}

async function seedOrders(escrow: Hex): Promise<void> {
  const account = privateKeyToAccount(KEYS.agent);
  const client = new AxionClient({ baseUrl: BASE, service: SERVICE, agent: AGENT, account });
  const payer = new Payer({ account, chainId: hardhat.id, rpcUrl: RPC, escrow });
  const store = new PurchaseStore(mkdtempSync(join(tmpdir(), 'axion-demo-')));
  const deps = { client, payer, store, pollMs: 500, timeoutMs: 90_000, log: (m: string) => console.log(`  · ${m}`) };

  const card = await purchase({ amountUsd: '12.00', merchant: `127.0.0.1:${PORT}`, sku: 'field-notebook' }, deps);
  const details = await client.card(card.order.order_id);
  console.log(`\ncard order ${card.order.order_id} — ${details.brand} ${details.pan} cvv ${details.cvv} exp ${details.exp_month}/${details.exp_year}`);

  const reward = await purchase({ amountUsd: '25.00', product: 'voucher', merchant: 'amazon' }, deps);
  console.log(`reward order ${reward.order.order_id} — ${reward.order.voucher?.brand} ${reward.order.voucher?.rail} ${reward.order.voucher?.link ?? reward.order.voucher?.code ?? ''}`);
}

async function main(): Promise<void> {
  await startNode();
  const { escrow, usdc } = await deployEscrow();
  await startWeb(escrow, usdc);

  const demo = process.argv.includes('--no-seed') ? Promise.resolve() : seedOrders(escrow);
  await demo.catch((e: Error) => console.error(`seed: ${e.message}`));

  console.log(
    [
      '',
      'Open:',
      `  ${BASE}/                          landing page`,
      `  ${BASE}/demo-store                shop checkout with a test card`,
      `  ${BASE}/agents/${AGENT}  agent rules, budget, orders and rewards`,
      `  ${BASE}/dashboard/orders          signed-in orders (sign up at ${BASE}/signup)`,
      '',
      'Ctrl+C stops the chain and the dev server.',
    ].join('\n'),
  );
}

function shutdown(): void {
  for (const c of children) c.kill();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((e) => {
  console.error(e);
  shutdown();
});
