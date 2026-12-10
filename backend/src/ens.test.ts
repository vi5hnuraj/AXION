import { afterEach, expect, it, vi } from 'vitest';
import { ViemEnsReader } from './ens';

const rpc = vi.hoisted(() => ({
  getBlockNumber: vi.fn(),
  getEnsAddress: vi.fn(),
  getEnsText: vi.fn(),
}));

vi.mock('viem', async (importOriginal) => ({
  ...await importOriginal<typeof import('viem')>(),
  createPublicClient: () => rpc,
}));

afterEach(() => vi.resetAllMocks());

it('rereads a consistent ENS policy at a fresh block when an RPC replica lags', async () => {
  rpc.getBlockNumber.mockResolvedValueOnce(100n).mockResolvedValueOnce(101n);
  rpc.getEnsAddress.mockResolvedValue('0x1111111111111111111111111111111111111111');
  rpc.getEnsText.mockImplementation(async ({ key, blockNumber }) => {
    if (blockNumber === 100n) throw new Error('Requested resource not found.');
    return key === 'axion.card-cap' ? '0.01' : null;
  });

  const snapshot = await new ViemEnsReader(undefined).readAgent('shopper.axion402.eth');

  expect(snapshot.blockNumber).toBe(101n);
  expect(snapshot.records.cardCap).toBe('0.01');
  expect(rpc.getBlockNumber.mock.calls).toEqual([[{ cacheTime: 0 }], [{ cacheTime: 0 }]]);
  expect(rpc.getEnsAddress).toHaveBeenLastCalledWith({ name: 'shopper.axion402.eth', blockNumber: 101n });
});

it('fails closed when the rules read fails for a non-transient reason', async () => {
  rpc.getBlockNumber.mockResolvedValue(100n);
  rpc.getEnsAddress.mockRejectedValue(new Error('Malformed resolver response'));
  rpc.getEnsText.mockResolvedValue(null);

  await expect(new ViemEnsReader(undefined).readAgent('shopper.axion402.eth'))
    .rejects.toMatchObject({ code: 'ens_unavailable' });
  expect(rpc.getBlockNumber).toHaveBeenCalledTimes(1);
});
