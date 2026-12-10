import { describe, expect, it, vi } from 'vitest';
import { type TransactionReceipt } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { Payer } from './chain';

const TOKEN = '0x0000000000000000000000000000000000000001';
const ESCROW = '0x0000000000000000000000000000000000000002';
const SWAP = '0x1234';
const RECEIPT = { status: 'success', blockNumber: 102n } as TransactionReceipt;

function setup() {
  const payer = new Payer({
    account: privateKeyToAccount('0x0000000000000000000000000000000000000000000000000000000000000001'),
    chainId: 11155111,
    escrow: ESCROW,
  });
  const head = vi.spyOn(payer.pub, 'getBlockNumber').mockResolvedValue(101n);
  const contract = vi.spyOn(payer.pub, 'readContract').mockImplementation(async ({ functionName, blockNumber }) => {
    if (functionName === 'usdc') return TOKEN;
    return blockNumber !== undefined && blockNumber >= RECEIPT.blockNumber ? 500_000n : 0n;
  });
  return { payer, head, contract };
}

describe('Payer confirmed transaction state', () => {
  it('reads the swap output from the confirmed block when the RPC head lags', async () => {
    const { payer, head, contract } = setup();
    vi.spyOn(payer.pub, 'waitForTransactionReceipt').mockResolvedValue(RECEIPT);
    await payer.waitFor(SWAP);

    expect(await payer.usdcBalance()).toBe(500_000n);
    expect(contract).toHaveBeenLastCalledWith(expect.objectContaining({ functionName: 'balanceOf', blockNumber: 102n }));

    head.mockResolvedValue(104n);
    await payer.usdcBalance();
    expect(contract).toHaveBeenLastCalledWith(expect.objectContaining({ functionName: 'balanceOf', blockNumber: 104n }));
  });

  it('anchors reads when resuming from a saved swap receipt', async () => {
    const { payer, contract } = setup();
    vi.spyOn(payer.pub, 'getTransactionReceipt').mockResolvedValue(RECEIPT);
    expect(await payer.txStatus(SWAP)).toBe('success');
    expect(await payer.allowance()).toBe(500_000n);
    expect(contract).toHaveBeenLastCalledWith(expect.objectContaining({ functionName: 'allowance', blockNumber: 102n }));
  });

  it('falls back to a confirmed block when an RPC node has not indexed the reported head', async () => {
    const { payer, head, contract } = setup();
    await payer.usdc();
    vi.spyOn(payer.pub, 'waitForTransactionReceipt').mockResolvedValue(RECEIPT);
    await payer.waitFor(SWAP);
    head.mockResolvedValue(104n);
    contract.mockRejectedValueOnce(new Error('block not found: 0x68'));

    expect(await payer.usdcBalance()).toBe(500_000n);
    expect(contract).toHaveBeenNthCalledWith(2, expect.objectContaining({ functionName: 'balanceOf', blockNumber: 104n }));
    expect(contract).toHaveBeenLastCalledWith(expect.objectContaining({ functionName: 'balanceOf', blockNumber: 102n }));
  });
});
