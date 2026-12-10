import { describe, expect, it } from 'vitest';
import { hashTypedData, recoverTypedDataAddress, verifyMessage } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { approvalMessage, bodyHash, requestMessage } from './signing';
import { quoteTypedData } from './quote';

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');

describe('request signing', () => {
  const req = {
    service: 'axion402.eth',
    agent: 'shopper.alice.eth',
    method: 'post',
    path: '/v1/orders',
    timestamp: 1_733_400_000_000,
    idempotencyKey: 'abc-123',
    body: '{"amount_usd":"12.00"}',
  };

  it('builds a stable message', () => {
    const msg = requestMessage(req);
    expect(msg.split('\n')).toEqual([
      'aevumpay request v1',
      'service: axion402.eth',
      'agent: shopper.alice.eth',
      'method: POST',
      'path: /v1/orders',
      'timestamp: 1733400000000',
      'idempotency-key: abc-123',
      `body-sha256: ${bodyHash(req.body)}`,
    ]);
    expect(requestMessage({ ...req, idempotencyKey: null })).toContain('idempotency-key: -');
  });

  it('verifies a signature from the agent wallet and rejects a changed body', async () => {
    const signature = await account.signMessage({ message: requestMessage(req) });
    expect(await verifyMessage({ address: account.address, message: requestMessage(req), signature })).toBe(true);
    const tampered = requestMessage({ ...req, body: '{"amount_usd":"99.00"}' });
    expect(await verifyMessage({ address: account.address, message: tampered, signature })).toBe(false);
  });

  it('builds an approval message', () => {
    const msg = approvalMessage({
      service: 'axion402.eth',
      orderId: '0xABCDEF0000000000000000000000000000000000000000000000000000000001',
      decision: 'approve',
      timestamp: 1,
    });
    expect(msg).toContain('order: 0xabcdef');
    expect(msg).toContain('decision: approve');
  });
});

describe('quote typed data', () => {
  it('signs and recovers the operator', async () => {
    const data = quoteTypedData(11155111, '0x0000000000000000000000000000000000000001', {
      orderId: `0x${'11'.repeat(32)}`,
      payer: account.address,
      amount: 12_000_000n,
      expiry: 1_733_400_300n,
    });
    const signature = await account.signTypedData(data);
    expect(await recoverTypedDataAddress({ ...data, signature })).toBe(account.address);
    expect(hashTypedData(data)).toMatch(/^0x[0-9a-f]{64}$/);
  });
});
