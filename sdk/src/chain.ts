import { AEVUM_CHAIN, AEVUM_CHAIN_ID, ESCROW_STATE, escrowAbi, type EscrowState, type PaymentInstructions } from '@axion402/core';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  erc20Abi,
  http,
  isAddressEqual,
  maxUint256,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';
import { hardhat } from 'viem/chains';

export function chainFor(chainId: number, rpcUrl?: string): Chain {
  if (chainId === AEVUM_CHAIN_ID) return AEVUM_CHAIN;
  if (chainId === hardhat.id) return hardhat;
  return defineChain({
    id: chainId,
    name: `chain-${chainId}`,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: rpcUrl ? [rpcUrl] : [] } },
  });
}

export interface PayerOptions {
  account: PrivateKeyAccount;
  chainId: number;
  rpcUrl?: string;
  /** The escrow the agent trusts: the service's /v1/health, or the `escrow` setting. */
  escrow: Address;
}

/** The agent's side of the chain: balances, the one-time tUSD8 approval, and paying the escrow. */
export class Payer {
  readonly pub: PublicClient;
  readonly wallet: WalletClient;
  readonly account: PrivateKeyAccount;
  readonly chainId: number;
  readonly escrow: Address;
  private usdcAddress: Address | null = null;
  private confirmedBlock: bigint | undefined;

  constructor(o: PayerOptions) {
    const chain = chainFor(o.chainId, o.rpcUrl);
    const transport = http(o.rpcUrl, { timeout: 30_000, retryCount: 2 });
    this.account = o.account;
    this.chainId = o.chainId;
    this.escrow = o.escrow;
    this.pub = createPublicClient({ chain, transport, cacheTime: 0 }) as PublicClient;
    this.wallet = createWalletClient({ chain, transport, account: o.account });
  }

  /** The token the escrow takes, read from the escrow itself rather than from the server. */
  async usdc(): Promise<Address> {
    this.usdcAddress ??= await this.pub.readContract({ address: this.escrow, abi: escrowAbi, functionName: 'usdc' });
    return this.usdcAddress;
  }

  ethBalance(): Promise<bigint> {
    return this.pub.getBalance({ address: this.account.address });
  }

  async usdcBalance(): Promise<bigint> {
    const address = await this.usdc();
    return this.readConfirmedState((blockNumber) => this.pub.readContract({
      address,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [this.account.address],
      blockNumber,
    }));
  }

  async allowance(): Promise<bigint> {
    const address = await this.usdc();
    return this.readConfirmedState((blockNumber) => this.pub.readContract({
      address,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [this.account.address, this.escrow],
      blockNumber,
    }));
  }

  /** Lets the escrow pull tUSD8. Done once; the escrow only ever pulls the amount of a signed quote. */
  async approveEscrow(): Promise<Hex> {
    const { request } = await this.pub.simulateContract({
      address: await this.usdc(),
      abi: erc20Abi,
      functionName: 'approve',
      args: [this.escrow, maxUint256],
      account: this.account,
    });
    const hash = await this.wallet.writeContract(request);
    await this.waitFor(hash);
    return hash;
  }

  async escrowState(orderId: Hex): Promise<{ state: EscrowState; payer: Address; amount: bigint }> {
    const [payer, amount, , state] = await this.pub.readContract({
      address: this.escrow,
      abi: escrowAbi,
      functionName: 'orders',
      args: [orderId],
    });
    return { state: Number(state) as EscrowState, payer, amount };
  }

  /** Checks a quote against what the agent asked for and what it trusts, before any money moves. */
  async checkQuote(p: PaymentInstructions, expectedUnits: bigint): Promise<void> {
    if (p.chain_id !== this.chainId) throw new Error(`Quote is for chain ${p.chain_id}, wallet is on ${this.chainId}`);
    if (!isAddressEqual(p.escrow, this.escrow)) throw new Error(`Quote names escrow ${p.escrow}, expected ${this.escrow}`);
    if (!isAddressEqual(p.token, await this.usdc())) throw new Error(`Quote names token ${p.token}, the escrow takes ${await this.usdc()}`);
    if (BigInt(p.amount) !== expectedUnits) throw new Error(`Quote asks for ${p.amount} units, expected ${expectedUnits}`);
    if (p.expiry * 1000 < Date.now()) throw new Error('Quote has expired');
  }

  /** Sends pay(orderId, amount, expiry, signature). Returns once the transaction is broadcast. */
  async pay(orderId: Hex, p: PaymentInstructions): Promise<Hex> {
    const request = await this.readConfirmedState(async (blockNumber) => {
      const { request } = await this.pub.simulateContract({
        address: this.escrow,
        abi: escrowAbi,
        functionName: 'pay',
        args: [orderId, BigInt(p.amount), BigInt(p.expiry), p.signature],
        account: this.account,
        blockNumber,
      });
      if (blockNumber === undefined) return request;

      // Use the simulated block for gas as well so signing does not trigger a fresh estimate.
      const estimate = await this.pub.estimateContractGas({ ...request, blockNumber });
      return { ...request, gas: estimate + estimate / 5n };
    });
    return this.wallet.writeContract(request);
  }

  /**
   * Pulls the agent's own money back out of the escrow. The contract allows this 30 minutes after
   * payment if the order was never settled, so funds never depend on our server staying up.
   */
  async refundSelf(orderId: Hex): Promise<Hex> {
    const { request } = await this.pub.simulateContract({
      address: this.escrow,
      abi: escrowAbi,
      functionName: 'refund',
      args: [orderId],
      account: this.account,
    });
    const hash = await this.wallet.writeContract(request);
    await this.waitFor(hash);
    return hash;
  }

  async waitFor(hash: Hex): Promise<void> {
    const receipt = await this.pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (receipt.status !== 'success') throw new Error(`Transaction ${hash} reverted`);
    this.noteConfirmedBlock(receipt.blockNumber);
  }

  private noteConfirmedBlock(block: bigint): void {
    if (this.confirmedBlock === undefined || block > this.confirmedBlock) this.confirmedBlock = block;
  }

  // A load-balanced RPC may route a read to a node behind the receipt or reported head.
  // Retry only state reads at a known block. The transaction is broadcast after this returns.
  private async readConfirmedState<T>(read: (blockNumber?: bigint) => Promise<T>): Promise<T> {
    const confirmed = this.confirmedBlock;
    if (confirmed === undefined) return read();
    const latest = await this.pub.getBlockNumber();
    let blockNumber = latest > confirmed ? latest : confirmed;
    const retryDelays = [250, 750, 2_000, 4_000];
    for (let attempt = 0; ; attempt++) {
      try {
        return await read(blockNumber);
      } catch (error) {
        const delay = retryDelays[attempt];
        if (delay === undefined || !(error instanceof Error) || !/block not found|header not found|unknown block/i.test(error.message)) throw error;
        blockNumber = confirmed;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  /** 'success' | 'reverted' | 'pending' | 'unknown' for a transaction the agent sent earlier. */
  async txStatus(hash: Hex): Promise<'success' | 'reverted' | 'pending' | 'unknown'> {
    try {
      const r = await this.pub.getTransactionReceipt({ hash });
      this.noteConfirmedBlock(r.blockNumber);
      return r.status === 'success' ? 'success' : 'reverted';
    } catch {
      try {
        await this.pub.getTransaction({ hash });
        return 'pending';
      } catch {
        return 'unknown';
      }
    }
  }
}

export { ESCROW_STATE };
