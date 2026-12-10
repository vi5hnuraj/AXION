/**
 * Sign an invoice for an agent. This is the seller side of AevumPay.
 *
 *   npm run invoice -- --agent 0xAgent --amount 0.75 --minutes 30 --id inv-001
 *
 * Prints the four fields the contract checks: invoiceId, agent, amount, expiry,
 * plus the EIP-712 signature. Give them to the agent; it calls pay().
 */
import { parseArgs } from 'node:util';
import { keccak256, parseUnits, toHex, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const { values } = parseArgs({
  options: {
    agent: { type: 'string' },
    amount: { type: 'string', default: '0.50' },
    minutes: { type: 'string', default: '30' },
    id: { type: 'string' },
    contract: { type: 'string' },
    chain: { type: 'string', default: '44005' },
  },
});

const key = (process.env.OPERATOR_PRIVATE_KEY ?? process.env.DEPLOYER_PRIVATE_KEY) as Hex | undefined;
const contract = (values.contract ?? process.env.ESCROW_ADDRESS ?? process.env.AEVUM_PAY_ADDRESS) as Address | undefined;
if (!key) throw new Error('Set OPERATOR_PRIVATE_KEY or DEPLOYER_PRIVATE_KEY');
if (!contract) throw new Error('Set ESCROW_ADDRESS or pass --contract');
if (!values.agent) throw new Error('Pass --agent 0x...');
if (!values.id) throw new Error('Pass --id <readable id>');

const account = privateKeyToAccount(key);
const invoiceId = keccak256(toHex(values.id));
const amount = parseUnits(values.amount!, 6);
const expiry = BigInt(Math.floor(Date.now() / 1000) + Number(values.minutes) * 60);

const signature = await account.signTypedData({
  domain: { name: 'AevumPay', version: '1', chainId: Number(values.chain), verifyingContract: contract },
  types: {
    Invoice: [
      { name: 'invoiceId', type: 'bytes32' },
      { name: 'agent', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'expiry', type: 'uint256' },
    ],
  },
  primaryType: 'Invoice',
  message: { invoiceId, agent: values.agent as Address, amount, expiry },
});

console.log(
  JSON.stringify(
    {
      contract,
      chainId: Number(values.chain),
      label: values.id,
      invoiceId,
      agent: values.agent,
      amount: amount.toString(),
      amountHuman: values.amount,
      expiry: expiry.toString(),
      expiresAt: new Date(Number(expiry) * 1000).toISOString(),
      signer: account.address,
      signature,
    },
    null,
    2,
  ),
);
