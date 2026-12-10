import { AxionError, escrowAbi, quoteTypedData, type EscrowState, type QuoteMessage } from '@axion402/core';
import {
  createPublicClient,
  createWalletClient,
  http,
  type Address,
  type Chain as ViemChainDef,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { AEVUM_CHAIN } from '@axion402/core';

export interface EscrowOrder {
  payer: Address;
  amount: bigint;
  paidAt: number;
  state: EscrowState;
}

export type TxStatus = 'pending' | 'success' | 'reverted' | 'unknown';

/** Everything the order lifecycle needs from the chain. */
export interface Chain {
  readonly chainId: number;
  readonly escrow: Address;
  readonly usdc: Address;
  readonly operator: Address;
  signQuote(q: QuoteMessage): Promise<Hex>;
  /** Reads an order's escrow state at the configured confirmation depth. */
  readOrder(orderId: Hex): Promise<EscrowOrder>;
  sendSettle(orderId: Hex): Promise<Hex>;
  sendRefund(orderId: Hex): Promise<Hex>;
  txStatus(hash: Hex): Promise<TxStatus>;
}

export interface ViemChainOptions {
  rpcUrl: string;
  chain?: ViemChainDef;
  escrow: Address;
  usdc: Address;
  operatorKey: Hex;
  confirmations: number;
  /** Serialises operator transactions so two requests never reuse a nonce. */
  withOperatorLock: <T>(fn: () => Promise<T>) => Promise<T | null>;
}

export class ViemChain implements Chain {
  readonly chainId: number;
  readonly escrow: Address;
  readonly usdc: Address;
  readonly operator: Address;
  private readonly account: PrivateKeyAccount;
  private readonly pub: PublicClient;
  private readonly wallet: WalletClient;
  private readonly confirmations: number;
  private readonly withOperatorLock: ViemChainOptions['withOperatorLock'];

  constructor(o: ViemChainOptions) {
    const chain = o.chain ?? AEVUM_CHAIN;
    this.chainId = chain.id;
    this.escrow = o.escrow;
    this.usdc = o.usdc;
    this.account = privateKeyToAccount(o.operatorKey);
    this.operator = this.account.address;
    this.confirmations = o.confirmations;
    this.withOperatorLock = o.withOperatorLock;
    const transport = http(o.rpcUrl, { timeout: 20_000, retryCount: 1 });
    // cacheTime 0: never reuse a block number, or a read right after payment can miss it.
    this.pub = createPublicClient({ chain, transport, cacheTime: 0 }) as PublicClient;
    this.wallet = createWalletClient({ chain, transport, account: this.account });
  }

  signQuote(q: QuoteMessage): Promise<Hex> {
    return this.account.signTypedData(quoteTypedData(this.chainId, this.escrow, q));
  }

  async readOrder(orderId: Hex): Promise<EscrowOrder> {
    try {
      const latest = await this.pub.getBlockNumber();
      const blockNumber = latest > BigInt(this.confirmations) ? latest - BigInt(this.confirmations) : latest;
      const [payer, amount, paidAt, state] = await this.pub.readContract({
        address: this.escrow,
        abi: escrowAbi,
        functionName: 'orders',
        args: [orderId],
        blockNumber,
      });
      return { payer, amount, paidAt: Number(paidAt), state: Number(state) as EscrowState };
    } catch (e) {
      throw new AxionError('chain_unavailable', 'Could not read the escrow contract', {
        details: { cause: e instanceof Error ? e.message.slice(0, 200) : String(e) },
      });
    }
  }

  sendSettle(orderId: Hex): Promise<Hex> {
    return this.send('settle', orderId);
  }

  sendRefund(orderId: Hex): Promise<Hex> {
    return this.send('refund', orderId);
  }

  private async send(functionName: 'settle' | 'refund', orderId: Hex): Promise<Hex> {
    const hash = await this.withOperatorLock(async () => {
      const { request } = await this.pub.simulateContract({
        address: this.escrow,
        abi: escrowAbi,
        functionName,
        args: [orderId],
        account: this.account,
      });
      return this.wallet.writeContract(request);
    });
    if (!hash) throw new AxionError('chain_unavailable', 'Operator is busy; will retry');
    return hash;
  }

  async txStatus(hash: Hex): Promise<TxStatus> {
    try {
      const receipt = await this.pub.getTransactionReceipt({ hash });
      return receipt.status === 'success' ? 'success' : 'reverted';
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
