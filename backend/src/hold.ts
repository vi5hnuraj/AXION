import { RECORD_KEYS } from '@axion402/core';
import { createPublicClient, createWalletClient, encodeFunctionData, http, namehash, parseAbi, stringToBytes, toHex, type Address, type Hex, type PublicClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';
import type { HoldWriter } from './orders';

// The freeze role, possible only on ENSv2: the owner grants our service the right to set one
// text record, axion.hold, on their resolver. The service can put an agent on hold after it
// trips a rule, but cannot raise a cap or lift the owner's pause.

export const ENSV2_SET_TEXT_ABI = [
  {
    type: 'function',
    name: 'setText',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'name', type: 'bytes' },
      { name: 'key', type: 'string' },
      { name: 'value', type: 'string' },
    ],
    outputs: [],
  },
] as const;

const SET_TEXT_NODE_ABI = parseAbi(['function setText(bytes32 node, string key, string value)']);

/** Prefer the current ENS setter and preserve support for resolvers using DNS-encoded setters. */
export async function selectEnsWriteData(pub: PublicClient, from: Address, to: Address, current: Hex, legacy: Hex): Promise<Hex> {
  try {
    await pub.call({ account: from, to, data: current });
    return current;
  } catch (currentError) {
    try {
      await pub.call({ account: from, to, data: legacy });
      return legacy;
    } catch {
      throw currentError;
    }
  }
}

export function ensTextWriteData(pub: PublicClient, from: Address, resolver: Address, name: string, key: string, value: string) {
  const current = encodeFunctionData({ abi: SET_TEXT_NODE_ABI, functionName: 'setText', args: [namehash(normalize(name)), key, value] });
  const legacy = encodeFunctionData({ abi: ENSV2_SET_TEXT_ABI, functionName: 'setText', args: [dnsEncode(name), key, value] });
  return selectEnsWriteData(pub, from, resolver, current, legacy);
}

/** DNS wire format of a normalised name: each label as <length><bytes>, then a zero byte. */
export function dnsEncode(name: string): Hex {
  const parts: number[] = [];
  for (const label of normalize(name).split('.')) {
    const bytes = stringToBytes(label);
    if (bytes.length === 0 || bytes.length > 255) throw new Error(`Cannot DNS-encode label "${label}"`);
    parts.push(bytes.length, ...bytes);
  }
  parts.push(0);
  return toHex(new Uint8Array(parts));
}

export interface EnsHoldWriterOptions {
  rpcUrl: string;
  privateKey: Hex;
  /** Shares the operator's nonce lock, since the same key sends settle and refund. */
  withLock: <T>(fn: () => Promise<T>) => Promise<T | null>;
}

export class EnsHoldWriter implements HoldWriter {
  private readonly pub: PublicClient;
  private readonly account;
  private readonly wallet;

  constructor(private readonly o: EnsHoldWriterOptions) {
    const transport = http(o.rpcUrl, { timeout: 20_000, retryCount: 1 });
    this.account = privateKeyToAccount(o.privateKey);
    this.pub = createPublicClient({ chain: sepolia, transport, cacheTime: 0 }) as PublicClient;
    this.wallet = createWalletClient({ chain: sepolia, transport, account: this.account });
  }

  get address() {
    return this.account.address;
  }

  async placeHold(agentName: string, reason: string): Promise<Hex | null> {
    const name = normalize(agentName);
    // Looked up at write time, never cached: the owner may move the name to another resolver.
    const resolver = await this.pub.getEnsResolver({ name });
    const value = `${reason} (set by the service at ${new Date().toISOString()})`;
    return this.o.withLock(async () => {
      const data = await ensTextWriteData(this.pub, this.account.address, resolver, name, RECORD_KEYS.hold, value);
      return this.wallet.sendTransaction({ to: resolver, data });
    });
  }
}
