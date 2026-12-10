// Test doubles for the chain and ENS, used by backend and SDK tests.
import {
  AxionError,
  ESCROW_STATE,
  HEADERS,
  AEVUM_CHAIN_ID,
  quoteTypedData,
  requestMessage,
  type EscrowState,
  type QuoteMessage,
  type RawRecords,
} from '@axion402/core';
import { getAddress, isAddressEqual, keccak256, recoverTypedDataAddress, toHex, type Address, type Hex } from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';
import type { Chain, EscrowOrder, TxStatus } from './chain';
import { normalizeName, type AgentSnapshot, type EnsReader } from './ens';
import { parentName } from '@axion402/core';

const ZERO: Address = '0x0000000000000000000000000000000000000000';

/** An in-memory AxionEscrow with the same rules, and transactions that land when mine() is called. */
export class FakeChain implements Chain {
  readonly chainId = AEVUM_CHAIN_ID;
  readonly escrow: Address = getAddress('0x00000000000000000000000000000000000e5c20');
  readonly usdc: Address = '0x456569838f1d43009A91ebA4263147Afd7233483';
  readonly operator: Address;
  readonly orders = new Map<string, EscrowOrder>();
  readonly balances = new Map<string, bigint>();
  private readonly pending: Array<{ hash: Hex; apply: () => void }> = [];
  private readonly mined = new Map<string, TxStatus>();
  private nonce = 0;
  now = () => Math.floor(Date.now() / 1000);
  failNextSend = false;

  constructor(private readonly operatorAccount: PrivateKeyAccount) {
    this.operator = operatorAccount.address;
  }

  signQuote(q: QuoteMessage): Promise<Hex> {
    return this.operatorAccount.signTypedData(quoteTypedData(this.chainId, this.escrow, q));
  }

  async readOrder(orderId: Hex): Promise<EscrowOrder> {
    return this.orders.get(orderId.toLowerCase()) ?? { payer: ZERO, amount: 0n, paidAt: 0, state: ESCROW_STATE.None };
  }

  /** What an agent's pay() call does on-chain. Throws with the contract's error name. */
  async pay(payer: Address, orderId: Hex, amount: bigint, expiry: bigint, signature: Hex): Promise<Hex> {
    if (BigInt(this.now()) > expiry) throw new Error('QuoteExpired');
    if (this.orders.get(orderId.toLowerCase())) throw new Error('OrderExists');
    const signer = await recoverTypedDataAddress({
      ...quoteTypedData(this.chainId, this.escrow, { orderId, payer, amount, expiry }),
      signature,
    });
    if (!isAddressEqual(signer, this.operator)) throw new Error('BadSignature');
    this.orders.set(orderId.toLowerCase(), { payer: getAddress(payer), amount, paidAt: this.now(), state: ESCROW_STATE.Paid });
    return this.hash();
  }

  sendSettle(orderId: Hex): Promise<Hex> {
    return this.queue(orderId, ESCROW_STATE.Settled);
  }

  sendRefund(orderId: Hex): Promise<Hex> {
    return this.queue(orderId, ESCROW_STATE.Refunded);
  }

  async txStatus(hash: Hex): Promise<TxStatus> {
    if (this.mined.has(hash)) return this.mined.get(hash)!;
    return this.pending.some((p) => p.hash === hash) ? 'pending' : 'unknown';
  }

  /** Lands every queued operator transaction. */
  mine(): void {
    for (const p of this.pending.splice(0)) p.apply();
  }

  setState(orderId: Hex, state: EscrowState): void {
    const o = this.orders.get(orderId.toLowerCase());
    if (o) o.state = state;
  }

  private async queue(orderId: Hex, to: EscrowState): Promise<Hex> {
    if (this.failNextSend) {
      this.failNextSend = false;
      throw new Error('send failed');
    }
    const o = this.orders.get(orderId.toLowerCase());
    if (!o || o.state !== ESCROW_STATE.Paid) throw new Error('NotPaid');
    const hash = this.hash();
    this.pending.push({
      hash,
      apply: () => {
        if (o.state === ESCROW_STATE.Paid) {
          o.state = to;
          this.mined.set(hash, 'success');
        } else {
          this.mined.set(hash, 'reverted');
        }
      },
    });
    return hash;
  }

  private hash(): Hex {
    return keccak256(toHex(`tx-${this.nonce++}-${Math.random()}`));
  }
}

/** agent names and records held in memory. */
export class FakeEns implements EnsReader {
  readonly names = new Map<string, { address: Address | null; records: RawRecords }>();
  down = false;
  blockNumber = 1000n;

  set(name: string, address: Address | null, records: RawRecords): void {
    this.names.set(normalizeName(name), { address, records: { ...records } });
  }

  update(name: string, records: RawRecords): void {
    const n = this.names.get(normalizeName(name));
    if (!n) throw new Error(`unknown name ${name}`);
    n.records = { ...n.records, ...records };
  }

  async readAgent(raw: string): Promise<AgentSnapshot> {
    if (this.down) throw new AxionError('ens_unavailable', 'ENS is down (test)');
    const name = normalizeName(raw);
    const own = this.names.get(name);
    const p = parentName(name);
    const parent = p ? this.names.get(p) : undefined;
    return {
      name,
      address: own?.address ?? null,
      records: own?.records ?? {},
      parent: p ? (parent?.records ?? {}) : null,
      parentName: p,
      blockNumber: this.blockNumber,
    };
  }

  async readText(name: string, key: string): Promise<string | null> {
    void name;
    void key;
    return null;
  }
}

/** Builds a request signed by an agent wallet, as the SDK would send it. */
export async function signedRequest(
  account: PrivateKeyAccount,
  opts: {
    service: string;
    agent: string;
    method: 'GET' | 'POST';
    path: string;
    body?: unknown;
    idempotencyKey?: string;
    timestamp?: number;
    base?: string;
  },
): Promise<Request> {
  const raw = opts.body === undefined ? '' : JSON.stringify(opts.body);
  const timestamp = opts.timestamp ?? Date.now();
  const message = requestMessage({
    service: opts.service,
    agent: opts.agent,
    method: opts.method,
    path: opts.path,
    timestamp,
    idempotencyKey: opts.idempotencyKey ?? null,
    body: raw,
  });
  const signature = await account.signMessage({ message });
  const headers: Record<string, string> = {
    [HEADERS.agent]: opts.agent,
    [HEADERS.timestamp]: String(timestamp),
    [HEADERS.signature]: signature,
    'content-type': 'application/json',
  };
  if (opts.idempotencyKey) headers[HEADERS.idempotency] = opts.idempotencyKey;
  return new Request(`${opts.base ?? 'http://test.local'}${opts.path}`, {
    method: opts.method,
    headers,
    body: opts.method === 'GET' ? undefined : raw,
  });
}
